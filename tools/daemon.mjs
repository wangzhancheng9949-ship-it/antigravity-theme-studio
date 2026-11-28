#!/usr/bin/env node
/**
 * Antigravity Themes Background Persistence Daemon & In-App HUD Bridge (Cross-Platform)
 * 用法：
 *   node tools/daemon.mjs            仅运行后台主题守护进程 + 客户端快捷入口与静默更新提醒
 *   node tools/daemon.mjs --launch   一键启动 Antigravity（若装了汉化则优先调起汉化）并在后台自动保持主题
 *   node tools/daemon.mjs --stop     停止正在运行的主题守护进程并清理 HUD
 */

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import {
  PROJECT_ROOT,
  DAEMON_LOCK_FILE,
  CANDIDATE_CDP_PORTS,
  FALLBACK_LAUNCH_PORT,
  ensureStateDir,
  loadUserState,
  saveUserState,
  resolveEffectiveThemeId,
  loadCustomThemes,
  loadCustomWallpaperDataUrl,
  findAntigravityExecutable,
  findHansExecutable,
  launchStudioServer
} from "./platform.mjs";
import {
  computeThemeSignature,
  computeHudSignature,
  buildDaemonTickExpression,
  buildPageApplyExpression,
  buildHudMountExpression,
  buildFullCleanupExpression
} from "./skin-runtime.js";
import {
  getLocalVersion,
  compareSemver,
  checkForUpdate,
  performSelfUpdate
} from "./updater.mjs";

const THEMES_PATH = path.join(PROJECT_ROOT, "themes", "themes.json");
const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; // 每 6 小时静默检查一次
const UPDATE_RETRY_BACKOFF_MS = 30 * 60 * 1000;      // 离线/失败时 30 分钟后再试

function loadThemes() {
  const builtin = JSON.parse(fs.readFileSync(THEMES_PATH, "utf8")).themes;
  return [...loadCustomThemes(), ...builtin];
}

async function discoverPages() {
  for (const port of CANDIDATE_CDP_PORTS) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`, {
        signal: AbortSignal.timeout(700)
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
    }, 3000);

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
          resolve(msg.result?.result?.value);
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

async function launchClientIfNeeded() {
  const existing = await discoverPages();
  if (existing.connected) return;

  const hansExe = findHansExecutable();
  if (hansExe) {
    const args = process.platform === "win32" ? ["--app", "--nogui"] : ["--app"];
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(hansExe, args, {
      detached: true,
      stdio: "ignore",
      env,
      windowsHide: true
    });
    child.unref();
    return;
  }

  const agyExe = findAntigravityExecutable();
  if (agyExe) {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(agyExe, [`--remote-debugging-port=${FALLBACK_LAUNCH_PORT}`], {
      detached: true,
      stdio: "ignore",
      env,
      windowsHide: true
    });
    child.unref();
  }
}

function stopExistingDaemon() {
  if (!fs.existsSync(DAEMON_LOCK_FILE)) return false;
  try {
    const pid = Number(fs.readFileSync(DAEMON_LOCK_FILE, "utf8").trim());
    if (pid > 0 && pid !== process.pid) {
      process.kill(pid, "SIGTERM");
    }
  } catch {}
  try { fs.unlinkSync(DAEMON_LOCK_FILE); } catch {}
  return true;
}

function resolveUpdateNoticeForHud(state, localVersion) {
  // 1. 若用户刚在主题工坊点击了「在客户端预览提醒效果」，优先展示 30 秒演示胶囊
  if (state.demoNotice && state.demoNotice.expiresAt > Date.now()) {
    return {
      currentVersion: localVersion,
      latestVersion: state.demoNotice.latestVersion || "0.9.0",
      isDemo: true,
      nonce: state.demoNotice.nonce || ""
    };
  }
  // 2. 真实 GitHub Release 新版本提醒
  if (state.autoCheckUpdate === false) return null;
  const cache = state.updateCache;
  if (!cache || !cache.latestVersion) return null;
  if (compareSemver(cache.latestVersion, localVersion) <= 0) return null;
  if (state.dismissedUpdateVersion === cache.latestVersion) return null;
  return {
    currentVersion: localVersion,
    latestVersion: cache.latestVersion,
    releaseName: cache.releaseName || `v${cache.latestVersion}`,
    isDemo: false
  };
}

function spawnReplacementDaemon() {
  const daemonScript = path.join(PROJECT_ROOT, "tools", "daemon.mjs");
  const child = spawn(process.execPath, [daemonScript], {
    detached: true,
    stdio: "ignore",
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    windowsHide: true
  });
  child.unref();
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--stop")) {
    stopExistingDaemon();
    if (args.includes("--clean")) {
      const cdp = await discoverPages();
      if (cdp.connected) {
        const cleanExpr = buildFullCleanupExpression();
        for (const p of cdp.pages) {
          try { await evalInPage(p.webSocketDebuggerUrl, cleanExpr); } catch {}
        }
      }
    }
    console.log("Stopped Antigravity Themes daemon.");
    process.exit(0);
  }

  ensureStateDir();

  if (args.includes("--launch")) {
    await launchClientIfNeeded();
  }

  // 单实例锁：若已有其他守护在跑，本进程完成启动任务后直接退出
  if (fs.existsSync(DAEMON_LOCK_FILE)) {
    try {
      const pid = Number(fs.readFileSync(DAEMON_LOCK_FILE, "utf8").trim());
      if (pid > 0 && pid !== process.pid) {
        process.kill(pid, 0);
        process.exit(0);
      }
    } catch {}
  }

  fs.writeFileSync(DAEMON_LOCK_FILE, String(process.pid), "utf8");
  const cleanup = () => {
    try {
      const cur = Number(fs.readFileSync(DAEMON_LOCK_FILE, "utf8").trim());
      if (cur === process.pid) fs.unlinkSync(DAEMON_LOCK_FILE);
    } catch {}
  };
  process.on("exit", cleanup);
  process.on("SIGTERM", () => { cleanup(); process.exit(0); });
  process.on("SIGINT", () => { cleanup(); process.exit(0); });

  let disconnectedTicks = 0;
  let everConnected = false;
  let firstConnectedAt = 0;
  let updateCheckInFlight = false;
  let lastFailedCheckAt = 0;
  let lastOpenStudioAt = 0;
  let selfUpdateInFlight = false;
  let activeFlashToast = null;

  while (true) {
    try {
      const state = loadUserState();
      const localVersion = getLocalVersion();
      const targetThemeId = resolveEffectiveThemeId(state);
      const wantTheme = Boolean(state.autoPersist && targetThemeId);
      const wantHud = state.showQuickButton !== false || state.autoCheckUpdate !== false || Boolean(state.demoNotice);

      if (!wantTheme && !wantHud) {
        await new Promise((r) => setTimeout(r, 3000));
        continue;
      }

      const cdp = await discoverPages();
      if (!cdp.connected) {
        disconnectedTicks++;
        if ((everConnected && disconnectedTicks > 12) || (!everConnected && disconnectedTicks > 20)) {
          break;
        }
        await new Promise((r) => setTimeout(r, 1800));
        continue;
      }

      if (!everConnected) {
        everConnected = true;
        firstConnectedAt = Date.now();
        console.log(`[Antigravity Themes] Connected to Antigravity on port ${cdp.port} (${cdp.pages.length} page(s))`);
      }
      disconnectedTicks = 0;

      // 后台静默低频检查 GitHub 新版本（连接稳定 5 秒后首次触发，之后每 6 小时检查一次）
      if (
        state.autoCheckUpdate !== false &&
        !updateCheckInFlight &&
        Date.now() - firstConnectedAt >= 5000
      ) {
        const lastOkAt = state.updateCache?.checkedAt || 0;
        const dueForOk = Date.now() - lastOkAt >= UPDATE_CHECK_INTERVAL_MS;
        const dueAfterFail = Date.now() - lastFailedCheckAt >= UPDATE_RETRY_BACKOFF_MS;
        if (dueForOk && dueAfterFail) {
          updateCheckInFlight = true;
          checkForUpdate()
            .then((res) => {
              if (!res.ok) lastFailedCheckAt = Date.now();
            })
            .catch(() => {
              lastFailedCheckAt = Date.now();
            })
            .finally(() => {
              updateCheckInFlight = false;
            });
        }
      }

      // 清理过期的临时 Toast
      if (activeFlashToast && activeFlashToast.expiresAt < Date.now()) {
        activeFlashToast = null;
      }

      let theme = null;
      let expectedThemeSig = "";
      let customWp = "";
      if (wantTheme) {
        const themes = loadThemes();
        theme = themes.find((t) => t.id === targetThemeId) || null;
        if (theme) {
          customWp = state.wallpaperId === "custom" ? loadCustomWallpaperDataUrl() : "";
          expectedThemeSig = computeThemeSignature({
            theme,
            enhanced: state.enhanced,
            wallpaperId: state.wallpaperId,
            wallpaperOpacity: state.wallpaperOpacity,
            wallpaperBlur: state.wallpaperBlur,
            customWallpaperLen: customWp.length
          });
        }
      }

      const updateNotice = resolveUpdateNoticeForHud(state, localVersion);
      const hudOptions = {
        localVersion,
        showQuickButton: state.showQuickButton !== false,
        updateNotice,
        flashToast: activeFlashToast
      };
      const expectedHudSig = computeHudSignature(hudOptions);
      const tickExpr = buildDaemonTickExpression({
        expectedThemeSig,
        expectTheme: Boolean(theme),
        expectedHudSig
      });

      let applyExpr = null;
      let hudMountExpr = null;

      for (const page of cdp.pages) {
        try {
          const tick = await evalInPage(page.webSocketDebuggerUrl, tickExpr);
          if (!tick || tick.notReady) continue;

          // 1. 响应用户在客户端内点击「🎨 换肤」「⚡ 立即升级」「忽略此版」
          if (tick.action && tick.action.type) {
            const act = tick.action;
            if (act.type === "open-studio" && Date.now() - lastOpenStudioAt > 1500) {
              lastOpenStudioAt = Date.now();
              launchStudioServer();
            } else if (act.type === "dismiss-update" && act.version) {
              saveUserState({ dismissedUpdateVersion: String(act.version) });
              continue;
            } else if (act.type === "self-update" && !selfUpdateInFlight) {
              selfUpdateInFlight = true;
              performSelfUpdate({ skipDaemonRestart: true })
                .then(async (upRes) => {
                  if (upRes.updated) {
                    const doneHudExpr = buildHudMountExpression({
                      localVersion: upRes.to,
                      showQuickButton: state.showQuickButton !== false,
                      updateNotice: null,
                      flashToast: {
                        id: String(Date.now()),
                        text: `✅ 已升级至 v${upRes.to}！点击左下角「🎨 换肤」体验新皮肤`
                      }
                    });
                    const freshCdp = await discoverPages();
                    for (const fp of freshCdp.pages) {
                      try { await evalInPage(fp.webSocketDebuggerUrl, doneHudExpr); } catch {}
                    }
                    cleanup();
                    spawnReplacementDaemon();
                    process.exit(0);
                  }
                  selfUpdateInFlight = false;
                })
                .catch((err) => {
                  activeFlashToast = {
                    id: String(Date.now()),
                    text: `⚠️ 自动升级失败（${err.message || "网络异常"}），请打开工坊重试`,
                    expiresAt: Date.now() + 6500
                  };
                  selfUpdateInFlight = false;
                });
            }
          }

          // 2. 处理主题样式注入或官方主题礼让
          if (theme) {
            if (tick.themeState === "YIELDED") {
              saveUserState({ activeThemeId: null, scheduleEnabled: false });
              break;
            }
            if (tick.themeState === "NEEDS_APPLY") {
              if (!applyExpr) {
                applyExpr = buildPageApplyExpression({
                  theme,
                  enhanced: state.enhanced,
                  wallpaperId: state.wallpaperId,
                  wallpaperOpacity: state.wallpaperOpacity,
                  wallpaperBlur: state.wallpaperBlur,
                  customWallpaperDataUrl: customWp
                });
              }
              await evalInPage(page.webSocketDebuggerUrl, applyExpr);
            }
          }

          // 3. 挂载或同步客户端内 HUD（左下角快捷换肤按钮 + 右下角新版升级胶囊）
          if (!tick.hudOk) {
            if (!hudMountExpr) {
              hudMountExpr = buildHudMountExpression(hudOptions);
            }
            await evalInPage(page.webSocketDebuggerUrl, hudMountExpr);
          }
        } catch {}
      }
    } catch {}

    await new Promise((r) => setTimeout(r, 1500));
  }

  cleanup();
  process.exit(0);
}

main();
