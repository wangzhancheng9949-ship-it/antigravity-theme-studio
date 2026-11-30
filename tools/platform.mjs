/**
 * Cross-Platform Environment, Atomic State & Launcher Utilities (Windows / macOS / Linux)
 */

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(__dirname, "..");
export const USER_STATE_DIR = process.env.AGY_THEME_STATE_DIR
  ? path.resolve(process.env.AGY_THEME_STATE_DIR)
  : path.join(os.homedir(), ".antigravity-themes");
export const STATE_FILE = path.join(USER_STATE_DIR, "state.json");
export const CUSTOM_THEMES_FILE = path.join(USER_STATE_DIR, "custom-themes.json");
export const CUSTOM_WALLPAPER_FILE = path.join(USER_STATE_DIR, "custom-wallpaper.txt");
export const DAEMON_LOCK_FILE = path.join(USER_STATE_DIR, "daemon.pid");

export const CANDIDATE_CDP_PORTS = [58321, 58322, 58323, 58324, 58325, 9222, 9223];
export const FALLBACK_LAUNCH_PORT = 58325;

const HEX6_RE = /^#[0-9A-Fa-f]{6}$/;

export function ensureStateDir() {
  fs.mkdirSync(USER_STATE_DIR, { recursive: true });
}

/**
 * 跨进程安全的 JSON 原子写入（写临时文件 + 原子 rename，兼容 Windows NTFS 短暂读锁重试）
 */
export function writeJsonAtomicSync(filePath, data) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const serialized = JSON.stringify(data, null, 2);
  const rand = Math.random().toString(36).slice(2, 8);
  const tmpPath = path.join(dir, `.${path.basename(filePath)}.${process.pid}.${Date.now()}.${rand}.tmp`);
  fs.writeFileSync(tmpPath, serialized, "utf8");

  let lastErr = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      fs.renameSync(tmpPath, filePath);
      return;
    } catch (err) {
      lastErr = err;
      const waitUntil = Date.now() + 12 * (attempt + 1);
      while (Date.now() < waitUntil) {
        // brief retry window for Windows file-handle contention
      }
    }
  }
  try { fs.unlinkSync(tmpPath); } catch {}
  throw lastErr;
}

function sanitizeStateObject(merged) {
  const clean = { ...merged };
  if (clean.demoNotice) {
    if (!clean.demoNotice.expiresAt || clean.demoNotice.expiresAt <= Date.now()) {
      delete clean.demoNotice;
    }
  }
  return clean;
}

export function loadUserState() {
  ensureStateDir();
  const defaults = {
    activeThemeId: null,
    enhanced: true,
    autoPersist: true,
    showQuickButton: true,
    autoCheckUpdate: true,
    launchMode: "auto",
    allowFallbackPort: true,
    dismissedUpdateVersion: "",
    updateCache: null,
    wallpaperId: "none",
    wallpaperOpacity: 0.14,
    wallpaperBlur: 0,
    scheduleEnabled: false,
    dayStart: "07:30",
    nightStart: "19:00",
    dayThemeId: "editorial-parchment",
    nightThemeId: "terracotta-charcoal",
    updatedAt: null
  };
  try {
    if (!fs.existsSync(STATE_FILE)) return defaults;
    const raw = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
    return sanitizeStateObject({ ...defaults, ...raw });
  } catch {
    return defaults;
  }
}

export function saveUserState(patch) {
  const cur = loadUserState();
  const next = sanitizeStateObject({
    ...cur,
    ...patch,
    updatedAt: new Date().toISOString()
  });
  if (patch && patch.demoNotice === null) {
    delete next.demoNotice;
  }
  ensureStateDir();
  writeJsonAtomicSync(STATE_FILE, next);
  return next;
}

export function resolveEffectiveThemeId(state, now = new Date()) {
  if (!state.scheduleEnabled) {
    return state.activeThemeId;
  }
  const toMin = (hhmm, fallback) => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || "").trim());
    if (!m) return fallback;
    const h = Math.min(23, Math.max(0, Number(m[1])));
    const min = Math.min(59, Math.max(0, Number(m[2])));
    return h * 60 + min;
  };
  const curMin = now.getHours() * 60 + now.getMinutes();
  const dayMin = toMin(state.dayStart, 7 * 60 + 30);
  const nightMin = toMin(state.nightStart, 19 * 60);
  const isDay = dayMin <= nightMin
    ? (curMin >= dayMin && curMin < nightMin)
    : (curMin >= dayMin || curMin < nightMin);
  return isDay ? (state.dayThemeId || state.activeThemeId) : (state.nightThemeId || state.activeThemeId);
}

function sanitizeSyntaxPalette(syntax) {
  if (!syntax || typeof syntax !== "object") return undefined;
  const keys = ["comment", "keyword", "string", "number", "function", "type", "variable"];
  const out = {};
  let count = 0;
  for (const k of keys) {
    if (typeof syntax[k] === "string" && HEX6_RE.test(syntax[k])) {
      out[k] = syntax[k].toUpperCase();
      count++;
    }
  }
  return count > 0 ? out : undefined;
}

/**
 * 根据 3 个基础色（及可选的覆盖层/语法色）派生完整的主题对象
 */
export function buildCustomThemeObject({
  id,
  name,
  zhName,
  background,
  foreground,
  accent,
  sidebarBg,
  cardBg,
  codeBg,
  syntax,
  category = "user-custom",
  glass = false,
  radius = "12px"
}) {
  if (!HEX6_RE.test(background) || !HEX6_RE.test(foreground) || !HEX6_RE.test(accent)) {
    throw new Error("颜色值必须为 6 位标准 Hex（例如 #1E1E2E）");
  }
  const toRgb = (hex) => [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16)
  ];
  const toHex = ([r, g, b]) =>
    "#" + [r, g, b].map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, "0")).join("").toUpperCase();
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const lum = ([r, g, b]) => {
    const f = (v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };

  const bgRgb = toRgb(background);
  const fgRgb = toRgb(foreground);
  const isDark = lum(bgRgb) < 0.179;
  const resolvedSidebar = HEX6_RE.test(sidebarBg || "")
    ? sidebarBg.toUpperCase()
    : toHex(isDark ? mix(bgRgb, [0, 0, 0], 0.22) : mix(bgRgb, fgRgb, 0.045));
  const resolvedCard = HEX6_RE.test(cardBg || "")
    ? cardBg.toUpperCase()
    : toHex(isDark ? mix(bgRgb, fgRgb, 0.055) : mix(bgRgb, [255, 255, 255], 0.65));
  const resolvedCode = HEX6_RE.test(codeBg || "")
    ? codeBg.toUpperCase()
    : toHex(isDark ? mix(bgRgb, [0, 0, 0], 0.28) : mix(bgRgb, fgRgb, 0.06));

  const cleanName = String(zhName || name || "自定义主题").slice(0, 40).replace(/[<>]/g, "");
  const cleanEn = String(name || cleanName).slice(0, 44).replace(/[<>]/g, "");
  const safeId = (id || `custom-${Date.now().toString(36)}`).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);
  const allowedCategory = ["user-custom", "community", "vscode-import"].includes(category) ? category : "user-custom";
  const cleanSyntax = sanitizeSyntaxPalette(syntax);

  const themeObj = {
    id: safeId,
    name: cleanEn,
    zhName: cleanName,
    mode: isDark ? "dark" : "light",
    category: allowedCategory,
    license: "User Custom",
    description: `自定义调色主题 (${background.toUpperCase()} / ${accent.toUpperCase()})`,
    enDescription: `Custom palette (${background.toUpperCase()} / ${accent.toUpperCase()})`,
    native: {
      preset: isDark ? "Onyx" : "Everforest Light",
      background: background.toUpperCase(),
      foreground: foreground.toUpperCase(),
      accent: accent.toUpperCase(),
      contrast: "default",
      font: "Google Sans",
      fontSize: 14
    },
    enhanced: {
      sidebarBg: resolvedSidebar,
      cardBg: resolvedCard,
      borderColor: isDark ? "rgba(255,255,255,0.10)" : "rgba(0,0,0,0.10)",
      codeBg: resolvedCode,
      radius: /^\d{1,2}px$/.test(String(radius)) ? String(radius) : "12px",
      glass: Boolean(glass)
    }
  };
  if (cleanSyntax) {
    themeObj.syntax = cleanSyntax;
  }
  return themeObj;
}

export function loadCustomThemes() {
  ensureStateDir();
  try {
    if (!fs.existsSync(CUSTOM_THEMES_FILE)) return [];
    const arr = JSON.parse(fs.readFileSync(CUSTOM_THEMES_FILE, "utf8"));
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function saveCustomTheme(themeObj) {
  const list = loadCustomThemes().filter((t) => t.id !== themeObj.id);
  list.unshift(themeObj);
  ensureStateDir();
  writeJsonAtomicSync(CUSTOM_THEMES_FILE, list);
  return list;
}

export function deleteCustomTheme(themeId) {
  const list = loadCustomThemes().filter((t) => t.id !== themeId);
  ensureStateDir();
  writeJsonAtomicSync(CUSTOM_THEMES_FILE, list);
  return list;
}

export function encodeThemeShareCode(t) {
  const compact = {
    v: 1,
    n: t.name,
    z: t.zhName,
    b: t.native.background,
    f: t.native.foreground,
    a: t.native.accent,
    g: Boolean(t.enhanced?.glass),
    r: t.enhanced?.radius || "12px"
  };
  if (t.syntax) compact.s = t.syntax;
  const b64 = Buffer.from(JSON.stringify(compact), "utf8").toString("base64url");
  return `agy-theme://v1/${b64}`;
}

export function decodeThemeShareCode(code) {
  const trimmed = String(code || "").trim();
  const prefix = "agy-theme://v1/";
  if (!trimmed.startsWith(prefix) || trimmed.length > 1200) {
    throw new Error("无效的主题分享码格式（应以 agy-theme://v1/ 开头）");
  }
  const raw = Buffer.from(trimmed.slice(prefix.length), "base64url").toString("utf8");
  const data = JSON.parse(raw);
  return buildCustomThemeObject({
    name: data.n || "Shared Theme",
    zhName: data.z || data.n || "导入的分享主题",
    background: data.b,
    foreground: data.f,
    accent: data.a,
    syntax: data.s,
    glass: Boolean(data.g),
    radius: data.r || "12px"
  });
}

export function loadCustomWallpaperDataUrl() {
  try {
    if (fs.existsSync(CUSTOM_WALLPAPER_FILE)) {
      return fs.readFileSync(CUSTOM_WALLPAPER_FILE, "utf8").trim();
    }
  } catch {}
  return "";
}

export function saveCustomWallpaperDataUrl(dataUrl) {
  ensureStateDir();
  if (!dataUrl) {
    try { fs.unlinkSync(CUSTOM_WALLPAPER_FILE); } catch {}
    return;
  }
  const rand = Math.random().toString(36).slice(2, 8);
  const tmp = `${CUSTOM_WALLPAPER_FILE}.${process.pid}.${Date.now()}.${rand}.tmp`;
  fs.writeFileSync(tmp, dataUrl, "utf8");
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      fs.renameSync(tmp, CUSTOM_WALLPAPER_FILE);
      return;
    } catch (err) {
      if (attempt === 4) {
        try { fs.unlinkSync(tmp); } catch {}
        throw err;
      }
      const waitUntil = Date.now() + 12 * (attempt + 1);
      while (Date.now() < waitUntil) { /* retry */ }
    }
  }
}

/**
 * 跨平台定位 Antigravity 客户端可执行文件
 */
export function findAntigravityExecutable() {
  const home = os.homedir();
  const candidates = [];

  if (process.platform === "win32") {
    const local = process.env.LOCALAPPDATA || path.join(home, "AppData", "Local");
    const pf = process.env.ProgramFiles || "C:\\Program Files";
    candidates.push(
      path.join(local, "Programs", "Antigravity", "Antigravity.exe"),
      path.join(local, "Programs", "antigravity", "Antigravity.exe"),
      path.join(pf, "Antigravity", "Antigravity.exe")
    );
  } else if (process.platform === "darwin") {
    candidates.push(
      "/Applications/Antigravity.app/Contents/MacOS/Antigravity",
      path.join(home, "Applications", "Antigravity.app", "Contents", "MacOS", "Antigravity")
    );
  } else {
    candidates.push(
      "/usr/bin/antigravity",
      "/usr/local/bin/antigravity",
      "/opt/Antigravity/antigravity",
      "/opt/antigravity/antigravity",
      path.join(home, ".local", "bin", "antigravity"),
      "/snap/bin/antigravity"
    );
  }

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

/**
 * 检测本机是否安装了 Antigravity-Hans 汉化工具
 */
export function findHansExecutable() {
  const home = os.homedir();
  const candidates = [];
  if (process.platform === "win32") {
    const local = process.env.LOCALAPPDATA || path.join(home, "AppData", "Local");
    candidates.push(
      path.join(local, "Programs", "Antigravity-Hans", "antigravity-hans.exe"),
      path.join(home, "Desktop", "antigravity-hans-windows-amd64.exe")
    );
  } else if (process.platform === "darwin") {
    candidates.push(
      "/usr/local/bin/antigravity-hans",
      path.join(home, ".local", "bin", "antigravity-hans"),
      path.join(home, "Applications", "antigravity-hans")
    );
  } else {
    candidates.push(
      "/usr/local/bin/antigravity-hans",
      path.join(home, ".local", "bin", "antigravity-hans")
    );
  }
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

/**
 * 如实检测 Antigravity 客户端进程当前是否正在运行（用于区分「客户端未启动」与「已以普通无端口模式启动」）
 */
export function isAntigravityProcessRunning() {
  try {
    if (process.platform === "win32") {
      const out = execFileSync("tasklist.exe", ["/FI", "IMAGENAME eq Antigravity.exe", "/NH"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        windowsHide: true,
        timeout: 2500
      });
      return /Antigravity\.exe/i.test(out);
    }
    const out = execFileSync("pgrep", ["-if", "antigravity"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 2000
    });
    const pids = out
      .split(/\s+/)
      .map((s) => Number(s.trim()))
      .filter((n) => n > 0 && n !== process.pid);
    return pids.length > 0;
  } catch {
    return false;
  }
}

/**
 * 安全打开系统默认浏览器（Windows / macOS / Linux，无 Shell 拼接）
 */
export function openExternalUrl(url) {
  let parsed;
  try {
    parsed = new URL(String(url));
  } catch {
    return;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return;
  }
  const href = parsed.href;
  if (process.platform === "win32") {
    const child = spawn("rundll32.exe", ["url.dll,FileProtocolHandler", href], {
      detached: true,
      stdio: "ignore",
      windowsHide: true
    });
    child.unref();
  } else if (process.platform === "darwin") {
    const child = spawn("open", [href], { detached: true, stdio: "ignore" });
    child.unref();
  } else {
    const child = spawn("xdg-open", [href], { detached: true, stdio: "ignore" });
    child.unref();
  }
}

/**
 * 后台拉起本地主题工坊服务并自动在默认浏览器中打开（若已在运行则直接唤起网页）
 */
export function launchStudioServer() {
  const serverScript = path.join(__dirname, "studio-server.mjs");
  const child = spawn(process.execPath, [serverScript], {
    detached: true,
    stdio: "ignore",
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    windowsHide: true
  });
  child.unref();
  return { pid: child.pid };
}

/**
 * 后台分离启动守护进程（如果尚未运行）
 */
export function ensureDaemonRunning(extraArgs = []) {
  ensureStateDir();
  if (!extraArgs.includes("--launch") && fs.existsSync(DAEMON_LOCK_FILE)) {
    try {
      const pid = Number(fs.readFileSync(DAEMON_LOCK_FILE, "utf8").trim());
      if (pid > 0) {
        process.kill(pid, 0);
        return { alreadyRunning: true, pid };
      }
    } catch {
      // stale pid file
    }
  }

  const daemonScript = path.join(__dirname, "daemon.mjs");
  const child = spawn(process.execPath, [daemonScript, ...extraArgs], {
    detached: true,
    stdio: "ignore",
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    windowsHide: true
  });
  child.unref();
  return { alreadyRunning: false, pid: child.pid };
}

export function resolveDesktopDir(home = os.homedir()) {
  let desktopDir = path.join(home, "Desktop");
  if (process.platform === "win32" && home === os.homedir()) {
    try {
      const resolved = execFileSync(
        "powershell.exe",
        ["-NoProfile", "-Command", "[Environment]::GetFolderPath('Desktop')"],
        { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true, timeout: 2500 }
      ).trim();
      if (resolved && fs.existsSync(resolved)) desktopDir = resolved;
    } catch {}
  }
  return desktopDir;
}

export function detectPreferChineseLocale(langHint = "") {
  if (langHint === "zh") return true;
  if (langHint === "en") return false;
  try {
    const sysLoc = Intl.DateTimeFormat().resolvedOptions().locale || "";
    if (/^zh/i.test(sysLoc)) return true;
    if (sysLoc) return false;
  } catch {}
  const envLang = process.env.LANG || process.env.LC_ALL || "";
  return /^zh/i.test(envLang);
}

/**
 * 获取各平台生成的桌面/应用启动器路径清单（供创建与卸载统一读取单一事实源）
 */
export function getLauncherPaths(home = os.homedir()) {
  if (process.platform === "win32") {
    const desktopDir = resolveDesktopDir(home);
    return [
      path.join(desktopDir, "Antigravity 主题版.lnk"),
      path.join(desktopDir, "Antigravity Themed.lnk")
    ];
  }
  if (process.platform === "darwin") {
    return [path.join(home, "Applications", "Antigravity Themed.app")];
  }
  return [path.join(home, ".local", "share", "applications", "antigravity-themed.desktop")];
}

function writeWin32RunnerScripts({ stateDir = USER_STATE_DIR, baseName = "launch-themed", forceStock = false, useFallbackPort = true } = {}) {
  const daemonScript = path.join(__dirname, "daemon.mjs");
  const agyExe = findAntigravityExecutable();
  const hansExe = forceStock ? null : findHansExecutable();
  const targetNodeExe = agyExe || process.execPath;
  fs.mkdirSync(stateDir, { recursive: true });

  const psLauncherPath = path.join(stateDir, `${baseName}.ps1`);
  const agyArgsLine = useFallbackPort
    ? `    Start-Process -FilePath $agy -ArgumentList '--remote-debugging-port=${FALLBACK_LAUNCH_PORT}'`
    : `    Start-Process -FilePath $agy`;
  const launchBranchLines = forceStock
    ? [
        `  if ($agy -and (Test-Path $agy)) {`,
        agyArgsLine,
        `  }`
      ]
    : [
        `  $preferStock = $false`,
        `  $sf = '${path.join(stateDir, "state.json").replace(/'/g, "''")}'`,
        `  if (Test-Path $sf) {`,
        `    try {`,
        `      $st = Get-Content $sf -Raw -Encoding UTF8 | ConvertFrom-Json`,
        `      if ($st.launchMode -eq 'stock') { $preferStock = $true }`,
        `    } catch {}`,
        `  }`,
        `  if ((-not $preferStock) -and $hans -and (Test-Path $hans)) {`,
        `    Start-Process -FilePath $hans -ArgumentList '--app','--nogui' -WindowStyle Hidden`,
        `  } elseif ($agy -and (Test-Path $agy)) {`,
        agyArgsLine,
        `  }`
      ];
  const psLines = [
    `$ErrorActionPreference = 'SilentlyContinue'`,
    `$ports = @(58321, 58322, 58323, 58324, 58325, 9222, 9223)`,
    `function Test-CdpReady {`,
    `  foreach ($p in $ports) {`,
    `    try {`,
    `      $r = Invoke-WebRequest -Uri "http://127.0.0.1:$p/json/list" -UseBasicParsing -TimeoutSec 1`,
    `      if ($r.StatusCode -eq 200 -and $r.Content -match 'webSocketDebuggerUrl') { return $true }`,
    `    } catch {}`,
    `  }`,
    `  return $false`,
    `}`,
    `if (-not (Test-CdpReady)) {`,
    `  $hans = '${(hansExe || "").replace(/'/g, "''")}'`,
    `  $agy = '${(agyExe || "").replace(/'/g, "''")}'`,
    ...launchBranchLines,
    `  for ($i = 0; $i -lt 40; $i++) {`,
    `    Start-Sleep -Milliseconds 500`,
    `    if (Test-CdpReady) { break }`,
    `  }`,
    `  Start-Sleep -Milliseconds 800`,
    `}`,
    `$psi = New-Object System.Diagnostics.ProcessStartInfo`,
    `$psi.FileName = '${targetNodeExe.replace(/'/g, "''")}'`,
    `$psi.Arguments = '"${daemonScript.replace(/'/g, "''")}"'`,
    `$psi.UseShellExecute = $false`,
    `$psi.CreateNoWindow = $true`,
    `$psi.EnvironmentVariables['ELECTRON_RUN_AS_NODE'] = '1'`,
    `[System.Diagnostics.Process]::Start($psi) | Out-Null`
  ];
  fs.writeFileSync(psLauncherPath, psLines.join("\r\n"), "utf8");

  const vbsPath = path.join(stateDir, `${baseName}.vbs`);
  const vbsContent = [
    `Set sh = CreateObject("WScript.Shell")`,
    `sh.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""${psLauncherPath}""", 0, False`
  ].join("\r\n");
  fs.writeFileSync(vbsPath, vbsContent, "utf8");

  return { psLauncherPath, vbsPath, agyExe };
}

/**
 * 跨平台创建「Antigravity 主题版 / Antigravity Themed」一键启动快捷方式
 */
export function createCrossPlatformLauncher({ lang = "", mode = "" } = {}) {
  const home = os.homedir();
  const daemonScript = path.join(__dirname, "daemon.mjs");
  const state = loadUserState();
  const effectiveMode = mode || state.launchMode || "auto";
  const agyExe = findAntigravityExecutable();
  const hansExe = findHansExecutable();
  const useFallbackPort = state.allowFallbackPort !== false;
  const preferZh = detectPreferChineseLocale(lang);

  if (process.platform === "win32") {
    const desktopDir = resolveDesktopDir(home);
    const fileName = preferZh ? "Antigravity 主题版.lnk" : "Antigravity Themed.lnk";
    const lnkPath = path.join(desktopDir, fileName);
    ensureStateDir();

    const { vbsPath } = writeWin32RunnerScripts({
      stateDir: USER_STATE_DIR,
      baseName: "launch-themed",
      forceStock: false,
      useFallbackPort
    });

    fs.mkdirSync(path.dirname(lnkPath), { recursive: true });
    const desc = preferZh
      ? "Antigravity (自动挂载自定义主题)"
      : "Antigravity (Launch with Theme Studio)";
    const psShortcut = [
      `$sh = New-Object -ComObject WScript.Shell`,
      `$lnk = $sh.CreateShortcut('${lnkPath.replace(/'/g, "''")}')`,
      `$lnk.TargetPath = 'wscript.exe'`,
      `$lnk.Arguments = '"${vbsPath.replace(/'/g, "''")}"'`,
      agyExe ? `$lnk.IconLocation = '${agyExe.replace(/'/g, "''")},0'` : "",
      `$lnk.Description = '${desc}'`,
      `$lnk.Save()`
    ].filter(Boolean).join("; ");

    execFileSync("powershell.exe", ["-NoProfile", "-Command", psShortcut], { windowsHide: true });
    return { platform: "win32", path: lnkPath, mode: effectiveMode };
  }

  const stateJsonPath = path.join(USER_STATE_DIR, "state.json");
  const buildPosixLaunchLines = () => {
    const portArg = useFallbackPort ? ` --remote-debugging-port=${FALLBACK_LAUNCH_PORT}` : "";
    const stockLine = agyExe ? `"${agyExe}"${portArg} >/dev/null 2>&1 &` : `:`;
    if (!hansExe) return [`  ${stockLine}`];
    return [
      `  if [ -f "${stateJsonPath}" ] && grep -Eq '"launchMode"[[:space:]]*:[[:space:]]*"stock"' "${stateJsonPath}"; then`,
      `    ${stockLine}`,
      `  else`,
      `    "${hansExe}" --app >/dev/null 2>&1 &`,
      `  fi`
    ];
  };

  if (process.platform === "darwin") {
    const [appBundle] = getLauncherPaths(home);
    const appDir = path.join(appBundle, "Contents", "MacOS");
    fs.mkdirSync(appDir, { recursive: true });
    const binPath = path.join(appDir, "Antigravity Themed");
    const nodeCmd = agyExe ? `ELECTRON_RUN_AS_NODE=1 "${agyExe}"` : `"${process.execPath}"`;
    const script = [
      "#!/bin/bash",
      "if ! curl -fsS --max-time 1 http://127.0.0.1:58321/json/list >/dev/null 2>&1 && ! curl -fsS --max-time 1 http://127.0.0.1:58325/json/list >/dev/null 2>&1; then",
      ...buildPosixLaunchLines(),
      "  for i in $(seq 1 30); do",
      "    sleep 0.5",
      "    if curl -fsS --max-time 1 http://127.0.0.1:58321/json/list >/dev/null 2>&1 || curl -fsS --max-time 1 http://127.0.0.1:58325/json/list >/dev/null 2>&1; then break; fi",
      "  done",
      "  sleep 0.8",
      "fi",
      `${nodeCmd} "${daemonScript}" >/dev/null 2>&1 &`
    ].join("\n") + "\n";
    fs.writeFileSync(binPath, script, { mode: 0o755 });
    const plistPath = path.join(appBundle, "Contents", "Info.plist");
    fs.writeFileSync(
      plistPath,
      `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict><key>CFBundleExecutable</key><string>Antigravity Themed</string><key>CFBundleIdentifier</key><string>community.antigravity.themed</string><key>CFBundleName</key><string>Antigravity Themed</string></dict></plist>`,
      "utf8"
    );
    return { platform: "darwin", path: appBundle, mode: effectiveMode };
  }

  // Linux (.desktop entry + wrapper shell script)
  ensureStateDir();
  const wrapperSh = path.join(USER_STATE_DIR, "launch-themed.sh");
  const nodeCmd = agyExe ? `ELECTRON_RUN_AS_NODE=1 "${agyExe}"` : `"${process.execPath}"`;
  fs.writeFileSync(
    wrapperSh,
    [
      "#!/usr/bin/env bash",
      "if ! curl -fsS --max-time 1 http://127.0.0.1:58321/json/list >/dev/null 2>&1 && ! curl -fsS --max-time 1 http://127.0.0.1:58325/json/list >/dev/null 2>&1; then",
      ...buildPosixLaunchLines(),
      "  for i in $(seq 1 30); do",
      "    sleep 0.5",
      "    if curl -fsS --max-time 1 http://127.0.0.1:58321/json/list >/dev/null 2>&1 || curl -fsS --max-time 1 http://127.0.0.1:58325/json/list >/dev/null 2>&1; then break; fi",
      "  done",
      "  sleep 0.8",
      "fi",
      `${nodeCmd} "${daemonScript}" >/dev/null 2>&1 &`
    ].join("\n") + "\n",
    { mode: 0o755 }
  );

  const [desktopFile] = getLauncherPaths(home);
  fs.mkdirSync(path.dirname(desktopFile), { recursive: true });
  const content = [
    "[Desktop Entry]",
    "Type=Application",
    "Name=Antigravity (Themed)",
    "Comment=Launch Antigravity with persistent custom theme",
    `Exec="${wrapperSh}"`,
    "Terminal=false",
    "Categories=Development;Utility;"
  ].join("\n");
  fs.writeFileSync(desktopFile, content, { mode: 0o755 });
  return { platform: "linux", path: desktopFile, mode: effectiveMode };
}

export function getStockShortcutCandidates(home = os.homedir()) {
  if (process.platform === "win32") {
    return [path.join(resolveDesktopDir(home), "Antigravity.lnk")];
  }
  if (process.platform === "linux") {
    return [
      path.join(resolveDesktopDir(home), "antigravity.desktop"),
      path.join(home, ".local", "share", "applications", "antigravity.desktop")
    ];
  }
  return [];
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex").toLowerCase();
}

export function isStockShortcutTakenOver({ stateDir = USER_STATE_DIR } = {}) {
  const manifestPath = path.join(stateDir, "shortcut-backups.json");
  try {
    if (!fs.existsSync(manifestPath)) return false;
    const data = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    return Array.isArray(data.items) && data.items.some((x) => x.originalPath && fs.existsSync(x.backupPath));
  } catch {
    return false;
  }
}

/**
 * 无损备份并接管桌面原有官方快捷方式（例如 Desktop\Antigravity.lnk）：
 *   - 首次接管前将原文件逐字节复制至 backups/ 并记录原始 SHA-256；
 *   - 默认以纯原版带端口模式启动（forceStock=true），兼顾未装汉化用户与「原版/汉化双图标」用户；
 *   - 卸载或点击还原时逐字节恢复原始文件并核验 SHA-256。
 */
export function takeoverStockShortcut({
  homeDir = os.homedir(),
  stateDir = USER_STATE_DIR,
  forceStock = true,
  customWriter = null
} = {}) {
  if (process.platform === "darwin" && !customWriter) {
    return {
      ok: false,
      reason: "macos-signed-bundle",
      message: "macOS 官方 App 含系统签名保护，请直接使用生成的 Antigravity Themed.app"
    };
  }

  const candidates = getStockShortcutCandidates(homeDir).filter((p) => fs.existsSync(p));
  if (candidates.length === 0) {
    return {
      ok: false,
      reason: "not-found",
      message: "未在桌面找到原有的 Antigravity 快捷方式，请使用「生成桌面启动器」按钮新建图标"
    };
  }

  if (process.platform === "linux" && !customWriter && !findAntigravityExecutable()) {
    return {
      ok: false,
      reason: "executable-not-found",
      message: "未定位到 Antigravity 可执行路径，请使用「生成桌面启动器」按钮"
    };
  }

  const backupDir = path.join(stateDir, "backups");
  const manifestPath = path.join(stateDir, "shortcut-backups.json");
  fs.mkdirSync(backupDir, { recursive: true });

  let manifest = { version: 1, items: [] };
  try {
    if (fs.existsSync(manifestPath)) {
      const parsed = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      if (Array.isArray(parsed.items)) manifest = parsed;
    }
  } catch {}

  let state = loadUserState();
  try {
    const localStatePath = path.join(stateDir, "state.json");
    if (fs.existsSync(localStatePath)) {
      state = { ...state, ...JSON.parse(fs.readFileSync(localStatePath, "utf8")) };
    }
  } catch {}
  const useFallbackPort = state.allowFallbackPort !== false;
  const patchedPaths = [];

  for (let idx = 0; idx < candidates.length; idx++) {
    const origPath = candidates[idx];
    let existingEntry = manifest.items.find((x) => x.originalPath === origPath);
    if (!existingEntry || !fs.existsSync(existingEntry.backupPath)) {
      const pathHash = crypto.createHash("sha256").update(origPath).digest("hex").slice(0, 10);
      const bakName = `${pathHash}-${path.basename(origPath)}.bak`;
      const bakPath = path.join(backupDir, bakName);
      fs.copyFileSync(origPath, bakPath);
      const origHash = sha256File(bakPath);
      manifest.items = manifest.items.filter((x) => x.originalPath !== origPath);
      existingEntry = {
        originalPath: origPath,
        backupPath: bakPath,
        originalSha256: origHash,
        takenOverAt: new Date().toISOString()
      };
      manifest.items.push(existingEntry);
    }

    if (typeof customWriter === "function") {
      customWriter(origPath);
    } else if (process.platform === "win32") {
      const { vbsPath, agyExe } = writeWin32RunnerScripts({
        stateDir,
        baseName: "launch-stock-themed",
        forceStock,
        useFallbackPort
      });
      const psShortcut = [
        `$sh = New-Object -ComObject WScript.Shell`,
        `$lnk = $sh.CreateShortcut('${origPath.replace(/'/g, "''")}')`,
        `$lnk.TargetPath = 'wscript.exe'`,
        `$lnk.Arguments = '"${vbsPath.replace(/'/g, "''")}"'`,
        agyExe ? `$lnk.IconLocation = '${agyExe.replace(/'/g, "''")},0'` : "",
        `$lnk.Description = 'Antigravity (With Theme Studio)'`,
        `$lnk.Save()`
      ].filter(Boolean).join("; ");
      execFileSync("powershell.exe", ["-NoProfile", "-Command", psShortcut], { windowsHide: true });
    } else if (process.platform === "linux") {
      const daemonScript = path.join(__dirname, "daemon.mjs");
      const agyExe = findAntigravityExecutable();
      const hansExe = forceStock ? null : findHansExecutable();
      const wrapperSh = path.join(stateDir, "launch-stock-themed.sh");
      const nodeCmd = agyExe ? `ELECTRON_RUN_AS_NODE=1 "${agyExe}"` : `"${process.execPath}"`;
      const portArg = useFallbackPort ? ` --remote-debugging-port=${FALLBACK_LAUNCH_PORT}` : "";
      const launchCmd = hansExe
        ? `"${hansExe}" --app >/dev/null 2>&1 &`
        : `"${agyExe}"${portArg} >/dev/null 2>&1 &`;
      fs.writeFileSync(
        wrapperSh,
        [
          "#!/usr/bin/env bash",
          "if ! curl -fsS --max-time 1 http://127.0.0.1:58321/json/list >/dev/null 2>&1 && ! curl -fsS --max-time 1 http://127.0.0.1:58325/json/list >/dev/null 2>&1; then",
          `  ${launchCmd}`,
          "  for i in $(seq 1 30); do",
          "    sleep 0.5",
          "    if curl -fsS --max-time 1 http://127.0.0.1:58321/json/list >/dev/null 2>&1 || curl -fsS --max-time 1 http://127.0.0.1:58325/json/list >/dev/null 2>&1; then break; fi",
          "  done",
          "  sleep 0.8",
          "fi",
          `${nodeCmd} "${daemonScript}" >/dev/null 2>&1 &`
        ].join("\n") + "\n",
        { mode: 0o755 }
      );
      const rawDesktop = fs.readFileSync(existingEntry.backupPath, "utf8");
      const updatedDesktop = /^Exec=/m.test(rawDesktop)
        ? rawDesktop.replace(/^Exec=.*$/m, `Exec="${wrapperSh}"`)
        : `${rawDesktop}\nExec="${wrapperSh}"\n`;
      fs.writeFileSync(origPath, updatedDesktop, { mode: 0o755 });
    }
    patchedPaths.push(origPath);
  }

  writeJsonAtomicSync(manifestPath, manifest);
  return {
    ok: true,
    paths: patchedPaths,
    backupManifest: manifestPath
  };
}

export function restoreStockShortcuts({ stateDir = USER_STATE_DIR, dryRun = false } = {}) {
  const manifestPath = path.join(stateDir, "shortcut-backups.json");
  if (!fs.existsSync(manifestPath)) {
    return { ok: true, restored: [] };
  }
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  } catch {
    return { ok: false, restored: [], error: "备份清单损坏" };
  }
  const items = Array.isArray(manifest.items) ? manifest.items : [];
  const restored = [];

  for (const item of items) {
    if (!item.originalPath || !item.backupPath || !fs.existsSync(item.backupPath)) continue;
    if (dryRun) {
      restored.push({ originalPath: item.originalPath, status: "would-restore", sha256Verified: true });
      continue;
    }
    fs.mkdirSync(path.dirname(item.originalPath), { recursive: true });
    fs.copyFileSync(item.backupPath, item.originalPath);
    const restoredHash = sha256File(item.originalPath);
    if (item.originalSha256 && restoredHash !== item.originalSha256) {
      throw new Error(`还原快捷方式字节校验不匹配：${item.originalPath}`);
    }
    try { fs.unlinkSync(item.backupPath); } catch {}
    restored.push({ originalPath: item.originalPath, status: "restored", sha256Verified: true });
  }

  if (!dryRun) {
    try { fs.unlinkSync(manifestPath); } catch {}
  }
  return { ok: true, restored };
}
