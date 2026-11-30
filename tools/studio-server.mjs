#!/usr/bin/env node
/**
 * Antigravity Theme Studio Local Loopback Server (Windows / macOS / Linux)
 * 支持：24 套精选主题 + 可视化调色器 + VS Code 主题导入 + agy-theme:// 分享码 + 昼夜定时 + 程序化/本地壁纸 + 一键自更新
 */

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  PROJECT_ROOT,
  CANDIDATE_CDP_PORTS,
  loadUserState,
  saveUserState,
  resolveEffectiveThemeId,
  buildCustomThemeObject,
  loadCustomThemes,
  saveCustomTheme,
  deleteCustomTheme,
  encodeThemeShareCode,
  decodeThemeShareCode,
  loadCustomWallpaperDataUrl,
  saveCustomWallpaperDataUrl,
  isAntigravityProcessRunning,
  findHansExecutable,
  openExternalUrl,
  ensureDaemonRunning,
  createCrossPlatformLauncher,
  isStockShortcutTakenOver,
  takeoverStockShortcut,
  restoreStockShortcuts
} from "./platform.mjs";
import {
  getLocalVersion,
  checkForUpdate,
  performSelfUpdate,
  scheduleServerRestart
} from "./updater.mjs";
import "../gallery/vscode-import.js";

const THEMES_PATH = path.join(PROJECT_ROOT, "themes", "themes.json");
const GALLERY_DIR = path.join(PROJECT_ROOT, "gallery");
const GALLERY_PATH = path.join(GALLERY_DIR, "index.html");
const ASSETS_DIR = path.join(PROJECT_ROOT, "assets");
const RUNTIME_PATH = path.join(PROJECT_ROOT, "tools", "skin-runtime.js");
const HOST = "127.0.0.1";
const PORT = Number(process.env.AGY_STUDIO_PORT) || 3399;
const MAX_BODY_BYTES = 12 * 1024 * 1024;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp"
};

function loadAllThemes() {
  const builtin = JSON.parse(fs.readFileSync(THEMES_PATH, "utf8")).themes;
  const custom = loadCustomThemes();
  return [...custom, ...builtin];
}

async function loadRuntime() {
  const modUrl = `${pathToFileURL(RUNTIME_PATH).href}?t=${Date.now()}`;
  return import(modUrl);
}

async function discoverAntigravityCDP() {
  for (const port of CANDIDATE_CDP_PORTS) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`, {
        signal: AbortSignal.timeout(800)
      });
      if (!res.ok) continue;
      const list = await res.json();
      const pages = list.filter(
        (p) =>
          p.type === "page" &&
          p.webSocketDebuggerUrl &&
          p.url &&
          p.url !== "about:blank" &&
          !p.url.startsWith("devtools://")
      );
      if (pages.length > 0) return { connected: true, port, pages };
    } catch {}
  }
  return { connected: false, port: null, pages: [] };
}

function evalInPage(wsUrl, expression) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const timer = setTimeout(() => {
      try { ws.close(); } catch {}
      reject(new Error("CDP timeout"));
    }, 4000);

    ws.addEventListener("open", () => {
      ws.send(JSON.stringify({
        id: 1,
        method: "Runtime.evaluate",
        params: { expression, returnByValue: true }
      }));
    });

    ws.addEventListener("message", (ev) => {
      try {
        const msg = JSON.parse(String(ev.data));
        if (msg.id === 1) {
          clearTimeout(timer);
          ws.close();
          resolve(msg.result);
        }
      } catch (e) {
        clearTimeout(timer);
        ws.close();
        reject(e);
      }
    });

    ws.addEventListener("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

async function applyThemeToRunningPages(theme, state) {
  const cdp = await discoverAntigravityCDP();
  if (!cdp.connected) {
    return { connected: false, applied: 0, mappedVars: 0, port: null };
  }
  const customWp = state.wallpaperId === "custom" ? loadCustomWallpaperDataUrl() : "";
  const { buildPageApplyExpression } = await loadRuntime();
  const expr = buildPageApplyExpression({
    theme,
    enhanced: state.enhanced,
    wallpaperId: state.wallpaperId,
    wallpaperOpacity: state.wallpaperOpacity,
    wallpaperBlur: state.wallpaperBlur,
    customWallpaperDataUrl: customWp
  });

  let applied = 0;
  let mappedVars = 0;
  for (const page of cdp.pages) {
    try {
      const out = await evalInPage(page.webSocketDebuggerUrl, expr);
      const val = out?.result?.value;
      if (val?.mappedVars) mappedVars = Math.max(mappedVars, val.mappedVars);
      applied++;
    } catch {}
  }
  return { connected: true, applied, mappedVars, port: cdp.port };
}

async function syncHudToRunningPages(state) {
  const cdp = await discoverAntigravityCDP();
  if (!cdp.connected) return { connected: false, synced: 0 };
  const localVersion = getLocalVersion();
  const { buildHudMountExpression } = await loadRuntime();
  let updateNotice = null;
  if (state.demoNotice && state.demoNotice.expiresAt > Date.now()) {
    updateNotice = {
      currentVersion: localVersion,
      latestVersion: state.demoNotice.latestVersion || "0.9.0",
      isDemo: true,
      nonce: state.demoNotice.nonce || ""
    };
  }
  const allThemes = loadAllThemes();
  const targetId = resolveEffectiveThemeId(state);
  const expr = buildHudMountExpression({
    localVersion,
    showQuickButton: state.showQuickButton !== false,
    activeThemeId: targetId || "",
    wallpaperId: state.wallpaperId || "none",
    quickThemes: allThemes.map((t) => ({
      id: t.id,
      name: t.name,
      zhName: t.zhName,
      mode: t.mode,
      bg: t.native.background,
      card: t.enhanced?.cardBg || t.native.background,
      accent: t.native.accent
    })),
    updateNotice
  });
  let synced = 0;
  for (const page of cdp.pages) {
    try {
      await evalInPage(page.webSocketDebuggerUrl, expr);
      synced++;
    } catch {}
  }
  return { connected: true, synced, port: cdp.port };
}

async function readJsonBody(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new Error("请求数据过大（限制 8MB 以内）");
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

function sendJson(res, status, obj) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(obj));
}

function serveSafeStaticFile(res, baseDir, relativeSubpath) {
  const safeRel = relativeSubpath.replace(/^\/+/, "");
  const resolved = path.resolve(baseDir, safeRel);
  if (resolved !== baseDir && !resolved.startsWith(baseDir + path.sep)) {
    res.writeHead(403);
    res.end("Forbidden");
    return true;
  }
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    return false;
  }
  const ext = path.extname(resolved).toLowerCase();
  const mime = MIME_TYPES[ext] || "application/octet-stream";
  res.writeHead(200, { "Content-Type": mime, "Cache-Control": "no-store" });
  res.end(fs.readFileSync(resolved));
  return true;
}

const server = http.createServer(async (req, res) => {
  const actualPort = server.address()?.port || PORT;
  const hostHeader = req.headers.host || "";
  if (!hostHeader.startsWith("127.0.0.1:") && !hostHeader.startsWith("localhost:")) {
    res.writeHead(403);
    res.end("Forbidden: Invalid Host");
    return;
  }

  // 防护外部网页跨域请求本地回环 API (CSRF / Drive-by protection)
  if (req.method === "POST") {
    const origin = req.headers.origin || "";
    const fetchSite = req.headers["sec-fetch-site"] || "";
    const allowedOrigins = new Set([`http://127.0.0.1:${actualPort}`, `http://localhost:${actualPort}`]);
    if ((origin && !allowedOrigins.has(origin)) || fetchSite === "cross-site") {
      res.writeHead(403);
      res.end("Forbidden: Cross-origin request blocked");
      return;
    }
  }

  try {
    const url = new URL(req.url, `http://${HOST}:${actualPort}`);

    if (req.method === "GET") {
      if (url.pathname === "/" || url.pathname === "/index.html") {
        const html = fs.readFileSync(GALLERY_PATH, "utf8");
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
        res.end(html);
        return;
      }

      if (url.pathname === "/themes/themes.json") {
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end(fs.readFileSync(THEMES_PATH));
        return;
      }

      if (url.pathname.startsWith("/assets/")) {
        if (serveSafeStaticFile(res, ASSETS_DIR, url.pathname.slice("/assets/".length))) return;
      }

      if (!url.pathname.startsWith("/api/")) {
        const sub = url.pathname.startsWith("/gallery/")
          ? url.pathname.slice("/gallery/".length)
          : url.pathname.slice(1);
        if (sub && serveSafeStaticFile(res, GALLERY_DIR, sub)) return;
      }
    }

    if (req.method === "GET" && url.pathname === "/api/status") {
      const cdp = await discoverAntigravityCDP();
      const state = loadUserState();
      const clientRunningPlain = cdp.connected ? false : isAntigravityProcessRunning();
      sendJson(res, 200, {
        version: getLocalVersion(),
        platform: process.platform,
        connected: cdp.connected,
        runningWithoutCdp: clientRunningPlain,
        hansInstalled: Boolean(findHansExecutable()),
        stockShortcutTakenOver: isStockShortcutTakenOver(),
        port: cdp.port,
        pageCount: cdp.pages.length,
        state,
        effectiveThemeId: resolveEffectiveThemeId(state),
        builtinThemes: JSON.parse(fs.readFileSync(THEMES_PATH, "utf8")).themes,
        customThemes: loadCustomThemes(),
        hasCustomWallpaper: Boolean(loadCustomWallpaperDataUrl())
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/check-update") {
      const info = await checkForUpdate();
      sendJson(res, 200, info);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/update") {
      const result = await performSelfUpdate();
      sendJson(res, 200, { ok: true, ...result });
      if (result.updated) {
        server.close(() => {});
        scheduleServerRestart();
      }
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/launch-themed") {
      const existingCdp = await discoverAntigravityCDP();
      if (existingCdp.connected) {
        ensureDaemonRunning();
        sendJson(res, 200, { ok: true, connected: true, port: existingCdp.port });
        return;
      }
      if (isAntigravityProcessRunning()) {
        sendJson(res, 200, {
          ok: false,
          runningWithoutCdp: true
        });
        return;
      }
      saveUserState({ autoPersist: true });
      ensureDaemonRunning(["--launch"]);
      let connectedCdp = { connected: false, port: null };
      for (let i = 0; i < 12; i++) {
        await new Promise((r) => setTimeout(r, 450));
        connectedCdp = await discoverAntigravityCDP();
        if (connectedCdp.connected) break;
      }
      sendJson(res, 200, {
        ok: true,
        launched: true,
        connected: connectedCdp.connected,
        port: connectedCdp.port
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/custom-theme") {
      const body = await readJsonBody(req);
      const themeObj = body.shareCode
        ? decodeThemeShareCode(body.shareCode)
        : buildCustomThemeObject(body);
      const customThemes = saveCustomTheme(themeObj);
      const shareCode = encodeThemeShareCode(themeObj);
      sendJson(res, 200, { ok: true, theme: themeObj, shareCode, customThemes });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/import-vscode-theme") {
      const { rawJson, fileName = "" } = await readJsonBody(req);
      const converted = globalThis.AgyVsCodeTheme.convertVsCodeTheme(rawJson, fileName);
      const validated = buildCustomThemeObject({
        id: converted.id,
        name: converted.name,
        zhName: converted.zhName,
        background: converted.native.background,
        foreground: converted.native.foreground,
        accent: converted.native.accent,
        sidebarBg: converted.enhanced.sidebarBg,
        cardBg: converted.enhanced.cardBg,
        codeBg: converted.enhanced.codeBg,
        syntax: converted.syntax,
        category: "vscode-import"
      });
      validated.license = "VS Code Import";
      validated.description = converted.description;
      validated.enDescription = converted.enDescription;
      const customThemes = saveCustomTheme(validated);
      const shareCode = encodeThemeShareCode(validated);
      sendJson(res, 200, { ok: true, theme: validated, shareCode, customThemes });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/delete-custom-theme") {
      const { themeId } = await readJsonBody(req);
      const customThemes = deleteCustomTheme(themeId);
      sendJson(res, 200, { ok: true, customThemes });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/schedule") {
      const body = await readJsonBody(req);
      const savedState = saveUserState({
        scheduleEnabled: Boolean(body.scheduleEnabled),
        dayStart: String(body.dayStart || "07:30"),
        nightStart: String(body.nightStart || "19:00"),
        dayThemeId: String(body.dayThemeId || "editorial-parchment"),
        nightThemeId: String(body.nightThemeId || "terracotta-charcoal"),
        autoPersist: true
      });
      ensureDaemonRunning();

      const targetId = resolveEffectiveThemeId(savedState);
      const allThemes = loadAllThemes();
      const targetTheme = allThemes.find((t) => t.id === targetId);
      let live = { connected: false };
      if (targetTheme) {
        live = await applyThemeToRunningPages(targetTheme, savedState);
      }
      sendJson(res, 200, {
        ok: true,
        state: savedState,
        effectiveThemeName: targetTheme ? targetTheme.zhName : targetId,
        ...live
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/wallpaper") {
      const { dataUrl } = await readJsonBody(req);
      if (dataUrl && !/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(dataUrl)) {
        sendJson(res, 400, { ok: false, error: "仅支持 PNG / JPG / WebP / GIF 格式图片" });
        return;
      }
      saveCustomWallpaperDataUrl(dataUrl || "");
      const state = saveUserState({ wallpaperId: dataUrl ? "custom" : "none" });
      sendJson(res, 200, { ok: true, state });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/apply") {
      const body = await readJsonBody(req);
      const {
        themeId,
        enhanced = true,
        autoPersist = true,
        wallpaperId = "none",
        wallpaperOpacity = 0.14,
        wallpaperBlur = 0
      } = body;

      const allThemes = loadAllThemes();
      const theme = allThemes.find((t) => t.id === themeId);
      if (!theme) {
        sendJson(res, 404, { ok: false, error: `未找到主题 ${themeId}` });
        return;
      }

      const savedState = saveUserState({
        activeThemeId: theme.id,
        scheduleEnabled: Boolean(body.keepSchedule ? loadUserState().scheduleEnabled : false),
        enhanced: Boolean(enhanced),
        autoPersist: Boolean(autoPersist),
        wallpaperId,
        wallpaperOpacity: Number(wallpaperOpacity),
        wallpaperBlur: Number(wallpaperBlur)
      });

      if (savedState.autoPersist) {
        ensureDaemonRunning();
      }

      const live = await applyThemeToRunningPages(theme, savedState);
      if (!live.connected) {
        sendJson(res, 200, {
          ok: true,
          savedOnly: true,
          runningWithoutCdp: isAntigravityProcessRunning()
        });
        return;
      }

      sendJson(res, 200, {
        ok: true,
        ...live,
        themeName: theme.zhName,
        enThemeName: theme.name,
        shareCode: encodeThemeShareCode(theme),
        state: savedState
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/reset") {
      saveUserState({ activeThemeId: null, scheduleEnabled: false });
      const cdp = await discoverAntigravityCDP();
      if (cdp.connected) {
        const { buildPageResetExpression } = await loadRuntime();
        const expr = buildPageResetExpression();
        for (const page of cdp.pages) {
          try { await evalInPage(page.webSocketDebuggerUrl, expr); } catch {}
        }
      }
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/create-launcher") {
      const body = await readJsonBody(req);
      saveUserState({ autoPersist: true });
      ensureDaemonRunning();
      const result = createCrossPlatformLauncher({
        lang: body.lang || "",
        mode: body.mode || ""
      });
      sendJson(res, 200, { ok: true, ...result });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/takeover-shortcut") {
      const body = await readJsonBody(req);
      if (body.action === "restore") {
        const resRestore = restoreStockShortcuts();
        sendJson(res, 200, { ok: resRestore.ok, takenOver: false, ...resRestore });
        return;
      }
      const resTakeover = takeoverStockShortcut({ forceStock: body.forceStock !== false });
      if (resTakeover.ok) {
        saveUserState({ autoPersist: true });
        ensureDaemonRunning();
      }
      sendJson(res, 200, { ...resTakeover, takenOver: Boolean(resTakeover.ok) });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/hud-settings") {
      const body = await readJsonBody(req);
      const patch = {};
      if (typeof body.showQuickButton === "boolean") patch.showQuickButton = body.showQuickButton;
      if (typeof body.autoCheckUpdate === "boolean") patch.autoCheckUpdate = body.autoCheckUpdate;
      if (body.launchMode === "auto" || body.launchMode === "stock") patch.launchMode = body.launchMode;
      const savedState = saveUserState(patch);
      ensureDaemonRunning();
      const live = await syncHudToRunningPages(savedState);
      sendJson(res, 200, { ok: true, state: savedState, ...live });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/preview-notice") {
      const savedState = saveUserState({
        demoNotice: {
          latestVersion: "0.9.0",
          nonce: String(Date.now()),
          expiresAt: Date.now() + 180000
        }
      });
      ensureDaemonRunning();
      const live = await syncHudToRunningPages(savedState);
      sendJson(res, 200, { ok: true, ...live });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/shutdown") {
      sendJson(res, 200, { ok: true });
      setTimeout(() => process.exit(0), 80);
      return;
    }

    res.writeHead(404);
    res.end("Not Found");
  } catch (err) {
    sendJson(res, 400, { ok: false, error: err.message || String(err) });
  }
});

server.on("error", async (err) => {
  if (err.code === "EADDRINUSE") {
    if (!process.argv.includes("--no-open")) {
      openExternalUrl(`http://${HOST}:${PORT}`);
    }
    setTimeout(() => process.exit(0), 250);
    return;
  }
  console.error(err);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  const actualPort = server.address()?.port || PORT;
  console.log(`Antigravity Theme Studio v${getLocalVersion()} running at http://${HOST}:${actualPort}`);
  if (!process.argv.includes("--no-open")) {
    openExternalUrl(`http://${HOST}:${actualPort}`);
  }
});
