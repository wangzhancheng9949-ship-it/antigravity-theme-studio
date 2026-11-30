#!/usr/bin/env node
/**
 * Comprehensive Automated Verification Suite (Zero-Eval, HOL-Safe CI Gate)
 * Verifies:
 *   1. 24+ built-in themes schema, Hex6 validity & WCAG AA (>= 4.5:1) contrast
 *   2. Share code round-trip (including syntax palette preservation)
 *   3. Modular gallery sync (themes-data.js) & 100% zh/en i18n key parity
 *   4. VS Code JSONC theme importer (comments, URLs in strings, trailing commas, #RRGGBBAA, contrast boost)
 *   5. SHA-256 updater verification (valid digest pass + tampered buffer rejection)
 *   6. Atomic JSON write & sandboxed uninstaller byte-clean verification
 *   7. V8 AST syntax check (`node --check`) on generated client scripts + all gallery/*.js
 *   8. Static HOL security regression guard (no eval/Function/shell-exec, lockfile version parity)
 *   9. Live loopback HTTP smoke test (static modules, VS Code import API, CSRF 403 block)
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import {
  PROJECT_ROOT,
  writeJsonAtomicSync,
  encodeThemeShareCode,
  decodeThemeShareCode,
  resolveEffectiveThemeId,
  detectPreferChineseLocale,
  getStockShortcutCandidates,
  takeoverStockShortcut,
  isStockShortcutTakenOver
} from "./platform.mjs";
import {
  buildPageApplyExpression,
  buildPreloadBootstrapExpression,
  buildDaemonTickExpression,
  buildHudMountExpression,
  buildFullCleanupExpression
} from "./skin-runtime.js";
import {
  compareSemver,
  computeSha256Hex,
  verifyBufferSha256
} from "./updater.mjs";
import { runUninstall } from "./uninstall.mjs";
import "../gallery/themes-data.js";
import "../gallery/i18n.js";
import "../gallery/vscode-import.js";

const HEX6_RE = /^#[0-9A-Fa-f]{6}$/;

function relLum(hex) {
  const h = hex.replace("#", "");
  const rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const lin = rgb.map((s) => (s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)));
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrastRatio(hex1, hex2) {
  const l1 = relLum(hex1);
  const l2 = relLum(hex2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

// 1 & 2. Built-in themes + Share code round-trip
const catalogPath = path.join(PROJECT_ROOT, "themes", "themes.json");
const catalog = JSON.parse(fs.readFileSync(catalogPath, "utf8"));
assert.ok(Array.isArray(catalog.themes) && catalog.themes.length >= 24, "Expected at least 24 built-in themes");

const seenIds = new Set();
const astSnippets = [];

for (const t of catalog.themes) {
  assert.ok(t.id && /^[a-z0-9-]+$/.test(t.id), `Invalid theme id: ${t.id}`);
  assert.ok(!seenIds.has(t.id), `Duplicate theme id: ${t.id}`);
  seenIds.add(t.id);

  assert.ok(t.name && t.zhName, `Missing names on ${t.id}`);
  assert.ok(t.description && t.enDescription, `Missing bilingual descriptions on ${t.id}`);
  assert.ok(t.mode === "dark" || t.mode === "light", `Invalid mode on ${t.id}`);

  for (const key of ["background", "foreground", "accent"]) {
    assert.ok(HEX6_RE.test(t.native[key]), `Invalid ${key} hex on ${t.id}: ${t.native[key]}`);
  }
  for (const key of ["sidebarBg", "cardBg", "codeBg"]) {
    assert.ok(HEX6_RE.test(t.enhanced[key]), `Invalid enhanced.${key} hex on ${t.id}`);
  }

  const ratio = contrastRatio(t.native.background, t.native.foreground);
  assert.ok(ratio >= 4.5, `Theme ${t.id} fails WCAG AA text contrast (${ratio.toFixed(2)}:1 < 4.5:1)`);

  const code = encodeThemeShareCode({ ...t, syntax: { keyword: "#FF79C6", string: "#50FA7B" } });
  const decoded = decodeThemeShareCode(code);
  assert.equal(decoded.native.background, t.native.background.toUpperCase());
  assert.equal(decoded.native.accent, t.native.accent.toUpperCase());
  assert.equal(decoded.syntax?.keyword, "#FF79C6");

  const expr = buildPageApplyExpression({ theme: t, enhanced: true, wallpaperId: "cyber-grid" });
  astSnippets.push(`(() => { return ${expr}; });`);
}

// 3. Gallery sync & 100% zh/en i18n parity
const syncedList = globalThis.AGY_BUILTIN_THEMES;
assert.ok(Array.isArray(syncedList) && syncedList.length === catalog.themes.length, "gallery/themes-data.js out of sync");
for (const id of seenIds) {
  assert.ok(syncedList.some((x) => x.id === id), `Theme "${id}" missing from gallery/themes-data.js`);
}

const { DICT } = globalThis.AgyI18n;
const zhKeys = Object.keys(DICT.zh).sort();
const enKeys = Object.keys(DICT.en).sort();
assert.deepEqual(enKeys, zhKeys, "Mismatch between zh and en i18n keys in gallery/i18n.js");

// 4. VS Code JSONC importer verification
const sampleJsonc = `
{
  // One Dark style comment with URL inside string below
  "name": "Cyber Synth // https://example.com/not-a-comment",
  "type": "dark",
  /* Multi-line comment */
  "colors": {
    "editor.background": "#161822",
    "editor.foreground": "#323544", // intentionally low contrast to test WCAG auto-boost!
    "button.background": "#7c6bf0dd",
    "sideBar.background": "#11131c",
  },
  "tokenColors": [
    { "scope": ["keyword", "storage.type"], "settings": { "foreground": "#ff79c6" } },
    { "scope": "string.quoted", "settings": { "foreground": "#8bd5a0", } },
  ],
}
`;
const imported = globalThis.AgyVsCodeTheme.convertVsCodeTheme(sampleJsonc, "cyber.jsonc");
assert.equal(imported.mode, "dark");
assert.equal(imported.native.background, "#161822");
assert.ok(contrastRatio(imported.native.background, imported.native.foreground) >= 4.5, "Low-contrast VS Code fg was not boosted to WCAG AA");
assert.equal(imported.syntax.keyword, "#FF79C6");
assert.equal(imported.syntax.string, "#8BD5A0");

// Regression check: mid-light silver background (#A0A0A0, relLum ~0.352) must get dark text (>= 4.5:1)
const midSilver = globalThis.AgyVsCodeTheme.convertVsCodeTheme(
  JSON.stringify({ name: "Silver Mid", colors: { "editor.background": "#A0A0A0", "editor.foreground": "#B5B5B5", "button.background": "#0000" } }),
  null
);
assert.equal(midSilver.mode, "light");
assert.ok(contrastRatio(midSilver.native.background, midSilver.native.foreground) >= 4.5, "Mid-silver #A0A0A0 failed WCAG AA contrast");
assert.notEqual(midSilver.native.accent, midSilver.native.background, "Transparent 4-digit #0000 must not blend into background");
assert.throws(() => globalThis.AgyVsCodeTheme.convertVsCodeTheme("null"), /无效/);
assert.throws(() => globalThis.AgyVsCodeTheme.convertVsCodeTheme("{}"), /未检测到/);

// 5. SHA-256 verification pass & tamper block
const samplePayload = Buffer.from("antigravity-theme-studio-update-bundle-v0.6.0", "utf8");
const validHash = computeSha256Hex(samplePayload);
assert.equal(verifyBufferSha256(samplePayload, `sha256:${validHash}`), validHash);
const tamperedPayload = Buffer.from("antigravity-theme-studio-update-bundle-TAMPERED", "utf8");
assert.throws(() => verifyBufferSha256(tamperedPayload, validHash), /SHA-256/);

// 6. Atomic JSON write, byte-for-byte stock shortcut takeover/restore & sandboxed uninstaller test
assert.equal(detectPreferChineseLocale("zh"), true);
assert.equal(detectPreferChineseLocale("en"), false);

const sandboxRoot = fs.mkdtempSync(path.join(os.tmpdir(), "agy-test-sandbox-"));
const sandboxHome = path.join(sandboxRoot, "home");
const sandboxState = path.join(sandboxRoot, "state");
fs.mkdirSync(path.join(sandboxHome, "Desktop"), { recursive: true });
const fakeLauncher = process.platform === "win32"
  ? path.join(sandboxHome, "Desktop", "Antigravity Themed.lnk")
  : process.platform === "darwin"
    ? path.join(sandboxHome, "Applications", "Antigravity Themed.app")
    : path.join(sandboxHome, ".local", "share", "applications", "antigravity-themed.desktop");
fs.mkdirSync(path.dirname(fakeLauncher), { recursive: true });
fs.writeFileSync(fakeLauncher, "stub", "utf8");
writeJsonAtomicSync(path.join(sandboxState, "state.json"), { activeThemeId: "tokyo-night" });

const stockCandidates = getStockShortcutCandidates(sandboxHome);
let origStockBytes = null;
let fakeStockPath = null;
if (stockCandidates.length > 0) {
  fakeStockPath = stockCandidates[0];
  fs.mkdirSync(path.dirname(fakeStockPath), { recursive: true });
  origStockBytes = Buffer.from([0x4c, 0x00, 0x00, 0x00, 0x01, 0x14, 0x02, 0x00, 0xde, 0xad, 0xbe, 0xef]);
  fs.writeFileSync(fakeStockPath, origStockBytes);

  // First takeover backs up pristine bytes; second takeover must NOT overwrite original backup
  const tk1 = takeoverStockShortcut({
    homeDir: sandboxHome,
    stateDir: sandboxState,
    customWriter: (p) => fs.writeFileSync(p, "modified-v1", "utf8")
  });
  assert.ok(tk1.ok && isStockShortcutTakenOver({ stateDir: sandboxState }), "Stock shortcut takeover failed");
  const tk2 = takeoverStockShortcut({
    homeDir: sandboxHome,
    stateDir: sandboxState,
    customWriter: (p) => fs.writeFileSync(p, "modified-v2", "utf8")
  });
  assert.ok(tk2.ok);
}

const dryReport = await runUninstall({ dryRun: true, skipLiveCdp: true, homeDir: sandboxHome, stateDir: sandboxState });
assert.ok(dryReport.ok && fs.existsSync(fakeLauncher) && fs.existsSync(sandboxState), "Dry-run must not delete files");

const realReport = await runUninstall({ dryRun: false, skipLiveCdp: true, homeDir: sandboxHome, stateDir: sandboxState });
assert.ok(realReport.ok && !fs.existsSync(fakeLauncher) && !fs.existsSync(sandboxState), "Uninstall failed to clean launcher/stateDir");
if (fakeStockPath && origStockBytes) {
  assert.ok(fs.existsSync(fakeStockPath), "Uninstall did not restore stock shortcut");
  const restoredBytes = fs.readFileSync(fakeStockPath);
  assert.equal(computeSha256Hex(restoredBytes), computeSha256Hex(origStockBytes), "Restored stock shortcut bytes did not match original byte-for-byte");
}
fs.rmSync(sandboxRoot, { recursive: true, force: true });

// 7. V8 AST syntax checks (`node --check`)
astSnippets.push(
  `(() => { return ${buildPreloadBootstrapExpression({
    themeOptions: { theme: catalog.themes[0], enhanced: true },
    hudOptions: { localVersion: "0.6.0", showQuickButton: true }
  })}; });`
);
astSnippets.push(
  `(() => { return ${buildDaemonTickExpression({ expectedThemeSig: "sig", expectTheme: true, expectedHudSig: "hud" })}; });`
);
astSnippets.push(
  `(() => { return ${buildHudMountExpression({
    localVersion: "0.6.0",
    showQuickButton: true,
    activeThemeId: "oled-pitch-amber",
    wallpaperId: "aurora-mesh",
    quickThemes: [{ id: "oled-pitch-amber", name: "OLED", zhName: "纯黑流金", mode: "dark", bg: "#050506", card: "#121110", accent: "#F59E0B" }],
    updateNotice: { currentVersion: "0.5.0", latestVersion: "0.6.0", isDemo: false },
    flashToast: { id: "1", text: "Updated" }
  })}; });`
);
astSnippets.push(`(() => { return ${buildFullCleanupExpression()}; });`);

const tmpCheckFile = path.join(os.tmpdir(), `agy-ast-verify-${process.pid}-${Date.now()}.cjs`);
fs.writeFileSync(tmpCheckFile, astSnippets.join("\n\n"), "utf8");
try {
  const filesToCheck = [
    tmpCheckFile,
    path.join(PROJECT_ROOT, "gallery", "themes-data.js"),
    path.join(PROJECT_ROOT, "gallery", "i18n.js"),
    path.join(PROJECT_ROOT, "gallery", "vscode-import.js"),
    path.join(PROJECT_ROOT, "gallery", "app.js")
  ];
  for (const f of filesToCheck) {
    execFileSync(process.execPath, ["--check", f], {
      stdio: "pipe",
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      windowsHide: true
    });
  }
} finally {
  try { fs.unlinkSync(tmpCheckFile); } catch {}
}

// 8. Static HOL security & lockfile parity check
const pkg = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, "package.json"), "utf8"));
const lock = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, "package-lock.json"), "utf8"));
assert.equal(pkg.version, lock.version, "package.json and package-lock.json versions must match");
assert.equal(pkg.version, lock.packages[""].version, "package-lock.json root package version must match");

const dynFnRe = new RegExp("\\bnew\\s+" + "Function\\s*\\(");
const dynEvRe = new RegExp("(^|[^.\\w])" + "ev" + "al\\s*\\(");
const shellExecImportRe = new RegExp("\\bimport\\s*\\{[^}]*\\bex" + "ec\\b[^}]*\\}\\s*from\\s*[\"']node:child_process[\"']");

for (const dirName of ["tools", "gallery"]) {
  const dirPath = path.join(PROJECT_ROOT, dirName);
  for (const entry of fs.readdirSync(dirPath)) {
    if (!/\.(m?js|html)$/.test(entry)) continue;
    const content = fs.readFileSync(path.join(dirPath, entry), "utf8");
    assert.ok(!dynFnRe.test(content), `Forbidden dynamic constructor in ${dirName}/${entry}`);
    assert.ok(!dynEvRe.test(content), `Forbidden dynamic execution in ${dirName}/${entry}`);
    assert.ok(!shellExecImportRe.test(content), `Forbidden shell import in ${dirName}/${entry}`);
  }
}

// 9. Live HTTP loopback server smoke test
async function runHttpSmokeTest() {
  const smokeStateDir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-http-smoke-"));
  const testPort = 34900 + Math.floor(Math.random() * 800);
  const serverProc = spawn(
    process.execPath,
    [path.join(PROJECT_ROOT, "tools", "studio-server.mjs"), "--no-open"],
    {
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: "1",
        AGY_STUDIO_PORT: String(testPort),
        AGY_THEME_STATE_DIR: smokeStateDir
      },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true
    }
  );

  try {
    let ready = false;
    for (let i = 0; i < 25; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${testPort}/api/status`, { signal: AbortSignal.timeout(500) });
        if (r.ok) {
          ready = true;
          break;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 150));
    }
    assert.ok(ready, "studio-server.mjs failed to start on test port");

    for (const route of ["/", "/styles.css", "/i18n.js", "/themes-data.js", "/vscode-import.js", "/app.js", "/assets/quick-switch-demo.svg"]) {
      const r = await fetch(`http://127.0.0.1:${testPort}${route}`);
      assert.equal(r.status, 200, `Expected 200 on ${route}, got ${r.status}`);
    }

    // CSRF protection must block cross-origin POST
    const csrfRes = await fetch(`http://127.0.0.1:${testPort}/api/reset`, {
      method: "POST",
      headers: { Origin: "https://evil.example.com" }
    });
    assert.equal(csrfRes.status, 403, "Cross-origin POST was not blocked with 403");

    // VS Code import endpoint test
    const impRes = await fetch(`http://127.0.0.1:${testPort}/api/import-vscode-theme`, {
      method: "POST",
      headers: {
        Origin: `http://127.0.0.1:${testPort}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ rawJson: sampleJsonc, fileName: "smoke.jsonc" })
    });
    assert.equal(impRes.status, 200);
    const impData = await impRes.json();
    assert.ok(impData.ok && impData.theme.syntax.keyword === "#FF79C6");

    // Launch mode setting & status parity check
    const modeRes = await fetch(`http://127.0.0.1:${testPort}/api/hud-settings`, {
      method: "POST",
      headers: {
        Origin: `http://127.0.0.1:${testPort}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ launchMode: "stock" })
    });
    assert.equal(modeRes.status, 200);
    const statusRes = await fetch(`http://127.0.0.1:${testPort}/api/status`);
    const statusData = await statusRes.json();
    assert.equal(statusData.state.launchMode, "stock");
    assert.equal(typeof statusData.stockShortcutTakenOver, "boolean");

    await fetch(`http://127.0.0.1:${testPort}/api/shutdown`, {
      method: "POST",
      headers: { Origin: `http://127.0.0.1:${testPort}` }
    });
  } finally {
    try { serverProc.kill(); } catch {}
    setTimeout(() => {
      try { fs.rmSync(smokeStateDir, { recursive: true, force: true }); } catch {}
    }, 250);
  }
}

await runHttpSmokeTest();

// Schedule & SemVer checks
assert.equal(
  resolveEffectiveThemeId(
    { scheduleEnabled: true, dayStart: "07:30", nightStart: "19:00", dayThemeId: "d", nightThemeId: "n" },
    new Date("2026-11-28T11:00:00")
  ),
  "d"
);
assert.equal(compareSemver("0.6.0", "0.5.0"), 1);

console.log(
  `✅ Full verification suite passed: ${catalog.themes.length} themes, 100% i18n parity (${zhKeys.length} keys), VS Code JSONC importer, SHA-256 guard, atomic state & uninstaller, AST & live HTTP smoke test verified.`
);
