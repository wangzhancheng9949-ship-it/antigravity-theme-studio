#!/usr/bin/env node
/**
 * Antigravity Themes Persistent CDP Daemon & Instant HUD Bridge (Cross-Platform)
 * 架构特性：
 *   - 持久 WebSocket CDP 会话池（零轮询建连开销）
 *   - Runtime.addBinding("__agyStudioAction") 实现客户端按钮毫秒级事件直达（<2ms）
 *   - Page.addScriptToEvaluateOnNewDocument 实现页面重载首帧直涂防闪白
 *   - fs.watch 监听 ~/.antigravity-themes 状态变更即时同步，闲置时零 CDP 消息往返
 */

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import {
  PROJECT_ROOT,
  USER_STATE_DIR,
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
  buildPageResetExpression,
  buildPreloadBootstrapExpression,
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
const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const UPDATE_RETRY_BACKOFF_MS = 30 * 60 * 1000;
const HEALTH_TICK_MS = 5000;

function loadThemes() {
  const builtin = JSON.parse(fs.readFileSync(THEMES_PATH, "utf8")).themes;
  return [...loadCustomThemes(), ...builtin];
}

function toQuickThemesSummary(themes) {
  return themes.map((t) => ({
    id: t.id,
    name: t.name,
    zhName: t.zhName,
    mode: t.mode,
    bg: t.native.background,
    card: t.enhanced?.cardBg || t.native.background,
    accent: t.native.accent
  }));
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

class CdpPageSession {
  constructor(target, { onAction, onNavigate, onClose }) {
    this.id = target.id || target.webSocketDebuggerUrl;
    this.wsUrl = target.webSocketDebuggerUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.closed = false;
    this.preloadScriptId = null;
    this.preloadKey = "";
    this.appliedThemeSig = "";
    this.appliedHudSig = "";
    this.onAction = onAction;
    this.onNavigate = onNavigate;
    this.onClose = onClose;
  }

  connect() {
    return new Promise((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          this.close();
          reject(new Error("CDP connect timeout"));
        }
      }, 3500);

      ws.addEventListener("open", async () => {
        clearTimeout(timer);
        try {
          await this.send("Runtime.enable");
          await this.send("Page.enable");
          await this.send("Runtime.addBinding", { name: "__agyStudioAction" });
          if (!settled) {
            settled = true;
            resolve(this);
          }
        } catch (err) {
          this.close();
          if (!settled) {
            settled = true;
            reject(err);
          }
        }
      });

      ws.addEventListener("message", (ev) => {
        let msg;
        try {
          msg = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        if (msg.id && this.pending.has(msg.id)) {
          const item = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          clearTimeout(item.timer);
          if (msg.error) item.reject(new Error(msg.error.message || "CDP error"));
          else item.resolve(msg.result);
          return;
        }
        if (msg.method === "Runtime.bindingCalled" && msg.params?.name === "__agyStudioAction") {
          try {
            const parsed = JSON.parse(msg.params.payload);
            if (parsed && parsed.type && this.onAction) {
              this.onAction(parsed, this);
            }
          } catch {}
          return;
        }
        if (msg.method === "Page.frameNavigated" && !msg.params?.frame?.parentId) {
          this.appliedThemeSig = "";
          this.appliedHudSig = "";
          if (this.onNavigate) this.onNavigate(this);
        }
      });

      const handleDisconnect = () => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          reject(new Error("CDP socket closed before open"));
        }
        if (!this.closed) {
          this.closed = true;
          for (const [, item] of this.pending) {
            clearTimeout(item.timer);
            item.reject(new Error("CDP socket closed"));
          }
          this.pending.clear();
          if (this.onClose) this.onClose(this);
        }
      };

      ws.addEventListener("close", handleDisconnect);
      ws.addEventListener("error", handleDisconnect);
    });
  }

  send(method, params = {}, timeoutMs = 4000) {
    if (this.closed || !this.ws) {
      return Promise.reject(new Error("Session closed"));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout on ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  async evaluate(expression) {
    const res = await this.send("Runtime.evaluate", { expression, returnByValue: true });
    if (res?.exceptionDetails) {
      console.error(
        "[Antigravity Themes] Eval exception:",
        res.exceptionDetails.text,
        res.exceptionDetails.exception?.description || ""
      );
    }
    return res?.result?.value;
  }

  async syncPreloadScript(preloadKey, source) {
    if (this.preloadKey === preloadKey) return;
    if (this.preloadScriptId) {
      try {
        await this.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: this.preloadScriptId });
      } catch {}
      this.preloadScriptId = null;
    }
    if (source) {
      try {
        const res = await this.send("Page.addScriptToEvaluateOnNewDocument", { source });
        this.preloadScriptId = res?.identifier || null;
      } catch {}
    }
    this.preloadKey = preloadKey;
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    for (const [, item] of this.pending) {
      clearTimeout(item.timer);
      item.reject(new Error("Closed"));
    }
    this.pending.clear();
    try { this.ws?.close(); } catch {}
  }
}

async function evalOneShot(wsUrl, expression) {
  return new Promise((resolve) => {
    const ws = new WebSocket(wsUrl);
    const timer = setTimeout(() => {
      try { ws.close(); } catch {}
      resolve(null);
    }, 2200);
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
      } catch {
        clearTimeout(timer);
        ws.close();
        resolve(null);
      }
    });
    ws.addEventListener("error", () => {
      clearTimeout(timer);
      resolve(null);
    });
  });
}

async function launchClientIfNeeded(forceStock = false) {
  const existing = await discoverPages();
  if (existing.connected) return;

  const state = loadUserState();
  const preferStock = forceStock || state.launchMode === "stock";
  const hansExe = preferStock ? null : findHansExecutable();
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
    const launchArgs = state.allowFallbackPort !== false ? [`--remote-debugging-port=${FALLBACK_LAUNCH_PORT}`] : [];
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(agyExe, launchArgs, {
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
  if (state.demoNotice && state.demoNotice.expiresAt > Date.now()) {
    return {
      currentVersion: localVersion,
      latestVersion: state.demoNotice.latestVersion || "0.9.0",
      isDemo: true,
      nonce: state.demoNotice.nonce || ""
    };
  }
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
          await evalOneShot(p.webSocketDebuggerUrl, cleanExpr);
        }
      }
    }
    console.log("Stopped Antigravity Themes daemon.");
    process.exit(0);
  }

  ensureStateDir();

  if (args.includes("--launch")) {
    await launchClientIfNeeded(args.includes("--stock"));
  }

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

  const sessions = new Map();
  let stateWatcher = null;

  const cleanup = () => {
    try { stateWatcher?.close(); } catch {}
    for (const [, sess] of sessions) {
      sess.close();
    }
    sessions.clear();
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
  let wakeResolver = null;
  let syncRequested = false;

  const wakeDaemon = () => {
    syncRequested = true;
    if (wakeResolver) {
      const r = wakeResolver;
      wakeResolver = null;
      r();
    }
  };

  try {
    let debounceTimer = null;
    stateWatcher = fs.watch(USER_STATE_DIR, () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(wakeDaemon, 120);
    });
  } catch {}

  const handleClientAction = (act) => {
    if (!act || !act.type) return;
    console.log(`[Antigravity Themes] Client action: ${act.type}${act.themeId ? " -> " + act.themeId : ""}`);
    if (act.type === "open-studio" && Date.now() - lastOpenStudioAt > 1200) {
      lastOpenStudioAt = Date.now();
      launchStudioServer();
      return;
    }
    if (act.type === "quick-apply" && act.themeId) {
      saveUserState({ activeThemeId: String(act.themeId), scheduleEnabled: false, autoPersist: true });
      wakeDaemon();
      return;
    }
    if (act.type === "quick-wallpaper" && act.wallpaperId) {
      saveUserState({ wallpaperId: String(act.wallpaperId), autoPersist: true });
      wakeDaemon();
      return;
    }
    if (act.type === "quick-reset") {
      saveUserState({ activeThemeId: null, scheduleEnabled: false });
      wakeDaemon();
      return;
    }
    if (act.type === "yield-native") {
      saveUserState({ activeThemeId: null, scheduleEnabled: false });
      for (const [, s] of sessions) {
        s.appliedThemeSig = "";
      }
      wakeDaemon();
      return;
    }
    if (act.type === "dismiss-update" && act.version) {
      saveUserState({ dismissedUpdateVersion: String(act.version) });
      wakeDaemon();
      return;
    }
    if (act.type === "self-update" && !selfUpdateInFlight) {
      selfUpdateInFlight = true;
      const stateSnap = loadUserState();
      performSelfUpdate({ skipDaemonRestart: true })
        .then(async (upRes) => {
          if (upRes.updated) {
            const doneHudExpr = buildHudMountExpression({
              localVersion: upRes.to,
              showQuickButton: stateSnap.showQuickButton !== false,
              updateNotice: null,
              flashToast: {
                id: String(Date.now()),
                text: `✅ 已升级至 v${upRes.to}！点击左下角「🎨 换肤」体验新皮肤`
              }
            });
            for (const [, s] of sessions) {
              try { await s.evaluate(doneHudExpr); } catch {}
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
          wakeDaemon();
        });
    }
  };

  while (true) {
    syncRequested = false;
    try {
      const state = loadUserState();
      const localVersion = getLocalVersion();
      const targetThemeId = resolveEffectiveThemeId(state);
      const wantTheme = Boolean(state.autoPersist && targetThemeId);
      const wantHud = state.showQuickButton !== false || state.autoCheckUpdate !== false || Boolean(state.demoNotice);

      if (!wantTheme && !wantHud) {
        if (sessions.size > 0) {
          const cleanExpr = buildFullCleanupExpression();
          for (const [, sess] of sessions) {
            if (sess.closed) continue;
            try {
              await sess.syncPreloadScript("", null);
              await sess.evaluate(cleanExpr);
              sess.appliedThemeSig = "";
              sess.appliedHudSig = "";
            } catch {}
          }
        }
        await new Promise((r) => {
          wakeResolver = r;
          setTimeout(r, HEALTH_TICK_MS);
        });
        continue;
      }

      const cdp = await discoverPages();
      if (!cdp.connected) {
        for (const [, s] of sessions) s.close();
        sessions.clear();
        disconnectedTicks++;
        if ((everConnected && disconnectedTicks > 5) || (!everConnected && disconnectedTicks > 10)) {
          console.log("[Antigravity Themes] No active Antigravity CDP port detected; daemon exiting cleanly.");
          break;
        }
        await new Promise((r) => setTimeout(r, 2500));
        continue;
      }

      if (!everConnected) {
        everConnected = true;
        firstConnectedAt = Date.now();
        console.log(`[Antigravity Themes] Persistent CDP daemon attached on port ${cdp.port} (${cdp.pages.length} page(s))`);
      }
      disconnectedTicks = 0;

      // 清理已关闭页面的会话
      const liveIds = new Set(cdp.pages.map((p) => p.id || p.webSocketDebuggerUrl));
      for (const [id, sess] of sessions) {
        if (!liveIds.has(id) || sess.closed) {
          sess.close();
          sessions.delete(id);
        }
      }

      // 为新打开的窗口建立持久 WebSocket 会话
      for (const page of cdp.pages) {
        const key = page.id || page.webSocketDebuggerUrl;
        if (!sessions.has(key)) {
          try {
            const sess = new CdpPageSession(page, {
              onAction: (act) => handleClientAction(act),
              onNavigate: () => setTimeout(wakeDaemon, 180),
              onClose: (closedSess) => sessions.delete(closedSess.id)
            });
            await sess.connect();
            sessions.set(key, sess);
          } catch {}
        }
      }

      // 后台静默低频检查 GitHub 新版本（每 6 小时一次）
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
              else wakeDaemon();
            })
            .catch(() => {
              lastFailedCheckAt = Date.now();
            })
            .finally(() => {
              updateCheckInFlight = false;
            });
        }
      }

      if (activeFlashToast && activeFlashToast.expiresAt < Date.now()) {
        activeFlashToast = null;
      }

      const allThemes = loadThemes();
      let theme = null;
      let expectedThemeSig = "";
      let customWp = "";
      let themeOptions = null;

      if (wantTheme) {
        theme = allThemes.find((t) => t.id === targetThemeId) || null;
        if (theme) {
          customWp = state.wallpaperId === "custom" ? loadCustomWallpaperDataUrl() : "";
          themeOptions = {
            theme,
            enhanced: state.enhanced,
            wallpaperId: state.wallpaperId,
            wallpaperOpacity: state.wallpaperOpacity,
            wallpaperBlur: state.wallpaperBlur,
            customWallpaperDataUrl: customWp
          };
          expectedThemeSig = computeThemeSignature({
            ...themeOptions,
            customWallpaperLen: customWp.length
          });
        }
      }

      const updateNotice = resolveUpdateNoticeForHud(state, localVersion);
      const hudOptions = {
        localVersion,
        showQuickButton: state.showQuickButton !== false,
        activeThemeId: theme ? theme.id : "",
        wallpaperId: state.wallpaperId || "none",
        quickThemes: toQuickThemesSummary(allThemes),
        updateNotice,
        flashToast: activeFlashToast
      };
      const expectedHudSig = computeHudSignature(hudOptions);
      const preloadKey = `${expectedThemeSig}||${expectedHudSig}`;

      let applyExpr = null;
      let resetExpr = null;
      let hudMountExpr = null;
      let preloadSource = null;
      let needFastRetry = false;

      for (const [, sess] of sessions) {
        if (sess.closed) continue;
        try {
          if (sess.preloadKey !== preloadKey) {
            if (preloadSource === null) {
              preloadSource = (themeOptions || wantHud)
                ? buildPreloadBootstrapExpression({ themeOptions, hudOptions })
                : "";
            }
            await sess.syncPreloadScript(preloadKey, preloadSource);
          }

          if (!theme && sess.appliedThemeSig) {
            if (!resetExpr) resetExpr = buildPageResetExpression();
            await sess.evaluate(resetExpr);
            sess.appliedThemeSig = "";
          }

          const needThemeCheck = Boolean(theme) && sess.appliedThemeSig !== expectedThemeSig;
          const needHudCheck = sess.appliedHudSig !== expectedHudSig;
          if (!needThemeCheck && !needHudCheck) {
            continue;
          }

          const tick = await sess.evaluate(
            buildDaemonTickExpression({
              expectedThemeSig,
              expectTheme: Boolean(theme),
              expectedHudSig
            })
          );
          if (!tick || tick.notReady) {
            needFastRetry = true;
            continue;
          }

          if (tick.action) {
            handleClientAction(tick.action);
          }

          if (theme) {
            if (tick.themeState === "YIELDED") {
              handleClientAction({ type: "yield-native" });
              break;
            }
            if (tick.themeState === "NEEDS_APPLY") {
              if (!applyExpr) applyExpr = buildPageApplyExpression(themeOptions);
              const res = await sess.evaluate(applyExpr);
              if (res?.ok) sess.appliedThemeSig = expectedThemeSig;
              else if (res?.notReady) needFastRetry = true;
            } else if (tick.themeState === "OK") {
              sess.appliedThemeSig = expectedThemeSig;
            }
          } else {
            sess.appliedThemeSig = "";
          }

          if (!tick.hudOk) {
            if (!hudMountExpr) hudMountExpr = buildHudMountExpression(hudOptions);
            const res = await sess.evaluate(hudMountExpr);
            if (res?.ok) {
              sess.appliedHudSig = expectedHudSig;
              console.log(`[Antigravity Themes] Mounted quick-switch HUD (${hudOptions.quickThemes.length} themes)`);
            }
          } else {
            sess.appliedHudSig = expectedHudSig;
          }
        } catch {}
      }

      if (needFastRetry) {
        setTimeout(wakeDaemon, 350);
      }
    } catch {}

    if (!syncRequested) {
      await new Promise((r) => {
        wakeResolver = r;
        setTimeout(() => {
          if (wakeResolver === r) wakeResolver = null;
          r();
        }, HEALTH_TICK_MS);
      });
    }
  }

  cleanup();
  process.exit(0);
}

main();
