/**
 * Antigravity Theme Studio — Cross-Platform Self-Updater with SHA-256 Verification
 * 支持：
 *   1. 检查 GitHub Releases 最新版本（SemVer 比较，优雅处理离线/限流）
 *   2. 完整性校验：优先核验 GitHub Release API 原生 digest (sha256:...) 或附带 .sha256 校验文件
 *   3. 一键无损热更新：git 仓库优先 fast-forward pull；zip 解压版校验通过后覆盖并清理已废弃旧文件
 *   4. 个人配置与自定义主题/壁纸存放在 ~/.antigravity-themes/，更新零数据丢失
 */

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { PROJECT_ROOT, DAEMON_LOCK_FILE, ensureDaemonRunning, saveUserState } from "./platform.mjs";

const REPO_SLUG = "wangzhancheng9949-ship-it/antigravity-theme-studio";
const ALLOWED_DOWNLOAD_PREFIX = `https://github.com/${REPO_SLUG}/releases/download/`;

// 版本演进中已废弃的仓库内相对路径，zip 覆盖解压后自动清理避免残留
const OBSOLETE_RELATIVE_PATHS = [
  "tools/legacy-skin-v1.js"
];

export function getLocalVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, "package.json"), "utf8"));
    return String(pkg.version || "0.0.0").replace(/^v/i, "");
  } catch {
    return "0.0.0";
  }
}

export function compareSemver(a, b) {
  const pa = String(a).replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b).replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

export function computeSha256Hex(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex").toLowerCase();
}

export function verifyBufferSha256(buffer, expectedSha256) {
  const normalized = String(expectedSha256 || "")
    .trim()
    .replace(/^sha256:/i, "")
    .toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(normalized)) {
    throw new Error(`无效的 SHA-256 摘要格式：${expectedSha256}`);
  }
  const actual = computeSha256Hex(buffer);
  if (actual !== normalized) {
    throw new Error(`更新包 SHA-256 完整性校验失败（期望 ${normalized.slice(0, 12)}…，实际 ${actual.slice(0, 12)}…）`);
  }
  return actual;
}

function parseSha256FromDigestField(asset) {
  if (!asset || typeof asset.digest !== "string") return null;
  const m = /^sha256:([0-9a-fA-F]{64})$/.exec(asset.digest.trim());
  return m ? m[1].toLowerCase() : null;
}

export async function checkForUpdate() {
  const currentVersion = getLocalVersion();
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO_SLUG}/releases/latest`, {
      headers: {
        "User-Agent": `Antigravity-Theme-Studio/${currentVersion}`,
        "Accept": "application/vnd.github+json"
      },
      signal: AbortSignal.timeout(6000)
    });
    if (!res.ok) {
      return { ok: false, currentVersion, error: `GitHub API 返回状态 ${res.status}` };
    }
    const rel = await res.json();
    const latestVersion = String(rel.tag_name || "").replace(/^v/i, "");
    const hasUpdate = Boolean(latestVersion && compareSemver(latestVersion, currentVersion) > 0);
    const assets = Array.isArray(rel.assets) ? rel.assets : [];
    const zipAsset = assets.find(
      (a) => typeof a.name === "string" && a.name.endsWith(".zip") && typeof a.browser_download_url === "string"
    );
    const shaAsset = assets.find(
      (a) =>
        typeof a.name === "string" &&
        (a.name.endsWith(".sha256") || a.name === "SHA256SUMS.txt") &&
        typeof a.browser_download_url === "string"
    );

    const result = {
      ok: true,
      currentVersion,
      latestVersion,
      hasUpdate,
      releaseUrl: rel.html_url || `https://github.com/${REPO_SLUG}/releases`,
      releaseName: rel.name || `v${latestVersion}`,
      publishedAt: rel.published_at || "",
      assetName: zipAsset ? zipAsset.name : null,
      assetUrl: zipAsset ? zipAsset.browser_download_url : null,
      assetSha256: parseSha256FromDigestField(zipAsset),
      sha256Url: shaAsset ? shaAsset.browser_download_url : null
    };
    try {
      saveUserState({
        updateCache: {
          checkedAt: Date.now(),
          ok: true,
          latestVersion,
          releaseName: result.releaseName,
          releaseUrl: result.releaseUrl
        }
      });
    } catch {}
    return result;
  } catch (err) {
    return { ok: false, currentVersion, error: err.message || "网络不可用" };
  }
}

async function resolveExpectedSha256(info) {
  if (info.assetSha256) return info.assetSha256;
  if (!info.sha256Url || !info.sha256Url.startsWith(ALLOWED_DOWNLOAD_PREFIX)) return null;
  try {
    const res = await fetch(info.sha256Url, {
      headers: { "User-Agent": `Antigravity-Theme-Studio/${info.currentVersion}` },
      signal: AbortSignal.timeout(10000)
    });
    if (!res.ok) return null;
    const text = await res.text();
    for (const line of text.split(/\r?\n/)) {
      const m = /^([0-9a-fA-F]{64})(?:\s+\*?(.+))?$/.exec(line.trim());
      if (m) {
        const rawName = m[2] ? m[2].trim() : "";
        const baseName = rawName ? path.basename(rawName) : "";
        if (!baseName || !info.assetName || baseName === info.assetName) {
          return m[1].toLowerCase();
        }
      }
    }
  } catch {}
  return null;
}

function cleanupObsoleteFiles() {
  for (const rel of OBSOLETE_RELATIVE_PATHS) {
    const full = path.resolve(PROJECT_ROOT, rel);
    if (full.startsWith(PROJECT_ROOT + path.sep) && fs.existsSync(full)) {
      try { fs.rmSync(full, { force: true }); } catch {}
    }
  }
}

function restartDaemonIfRunning() {
  try {
    if (fs.existsSync(DAEMON_LOCK_FILE)) {
      const pid = Number(fs.readFileSync(DAEMON_LOCK_FILE, "utf8").trim());
      if (pid > 0 && pid !== process.pid) {
        try { process.kill(pid, "SIGTERM"); } catch {}
      }
      try { fs.unlinkSync(DAEMON_LOCK_FILE); } catch {}
      ensureDaemonRunning();
    }
  } catch {}
}

function tryGitPull() {
  const gitDir = path.join(PROJECT_ROOT, ".git");
  if (!fs.existsSync(gitDir)) return false;
  try {
    execFileSync("git", ["pull", "--ff-only", "origin", "main"], {
      cwd: PROJECT_ROOT,
      stdio: "pipe",
      windowsHide: true,
      timeout: 25000
    });
    return true;
  } catch {
    return false;
  }
}

function extractZipCrossPlatform(zipPath, destDir) {
  if (process.platform === "win32") {
    const cmd = `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${destDir.replace(/'/g, "''")}' -Force`;
    execFileSync("powershell.exe", ["-NoProfile", "-Command", cmd], {
      windowsHide: true,
      timeout: 30000
    });
    return;
  }
  try {
    execFileSync("unzip", ["-o", zipPath, "-d", destDir], { stdio: "pipe", timeout: 30000 });
  } catch {
    const safePy = [
      "import os, sys, zipfile",
      "zf = zipfile.ZipFile(sys.argv[1])",
      "dest = os.path.realpath(sys.argv[2])",
      "for m in zf.infolist():",
      "  p = os.path.realpath(os.path.join(dest, m.filename))",
      "  if p != dest and not p.startswith(dest + os.sep):",
      "    raise RuntimeError('Unsafe zip path: ' + m.filename)",
      "zf.extractall(dest)"
    ].join("\n");
    execFileSync("python3", ["-c", safePy, zipPath, destDir], { stdio: "pipe", timeout: 30000 });
  }
}

export async function performSelfUpdate({ skipDaemonRestart = false } = {}) {
  const info = await checkForUpdate();
  if (!info.ok) {
    throw new Error(info.error || "无法连接 GitHub 检查更新");
  }
  if (!info.hasUpdate) {
    return { updated: false, currentVersion: info.currentVersion, latestVersion: info.latestVersion, method: "none" };
  }

  // 模式 1：若为 git 克隆用户，优先安全 fast-forward pull，并核对拉取后本地版本确实高于旧版本
  if (tryGitPull() && compareSemver(getLocalVersion(), info.currentVersion) > 0) {
    try { saveUserState({ updateCache: null }); } catch {}
    if (!skipDaemonRestart) restartDaemonIfRunning();
    return { updated: true, from: info.currentVersion, to: getLocalVersion(), method: "git-pull", sha256Verified: true };
  }

  // 模式 2：免安装 zip 解压用户，自动下载最新官方 Release 压缩包，强制校验 SHA-256 后无损覆盖更新
  if (!info.assetUrl || !info.assetUrl.startsWith(ALLOWED_DOWNLOAD_PREFIX)) {
    throw new Error("未找到有效的官方 Release 更新压缩包，请前往 GitHub Releases 手动下载。");
  }

  const res = await fetch(info.assetUrl, {
    headers: { "User-Agent": `Antigravity-Theme-Studio/${info.currentVersion}` },
    signal: AbortSignal.timeout(45000)
  });
  if (!res.ok) {
    throw new Error(`下载更新包失败（HTTP ${res.status}）`);
  }

  const buf = Buffer.from(await res.arrayBuffer());
  const expectedSha256 = await resolveExpectedSha256(info);
  if (!expectedSha256) {
    throw new Error("未获取到官方 Release 包的 SHA-256 校验摘要，已拒绝安装未校验更新包（请前往 GitHub Releases 查看）。");
  }
  verifyBufferSha256(buf, expectedSha256);
  const sha256Verified = true;

  const tmpZip = path.join(os.tmpdir(), `agy-theme-update-${process.pid}-${Date.now()}.zip`);
  fs.writeFileSync(tmpZip, buf);

  try {
    extractZipCrossPlatform(tmpZip, PROJECT_ROOT);
    cleanupObsoleteFiles();
  } finally {
    try { fs.unlinkSync(tmpZip); } catch {}
  }

  if (process.platform !== "win32") {
    for (const f of ["start-studio.sh", "start-studio.command"]) {
      const p = path.join(PROJECT_ROOT, f);
      if (fs.existsSync(p)) {
        try { fs.chmodSync(p, 0o755); } catch {}
      }
    }
  }

  try { saveUserState({ updateCache: null }); } catch {}
  if (!skipDaemonRestart) restartDaemonIfRunning();
  return {
    updated: true,
    from: info.currentVersion,
    to: getLocalVersion(),
    method: "release-zip",
    sha256Verified
  };
}

/**
 * 延迟重启当前 studio-server.mjs 进程以加载最新后端代码
 */
export function scheduleServerRestart() {
  const serverScript = path.join(PROJECT_ROOT, "tools", "studio-server.mjs");
  setTimeout(() => {
    const child = spawn(process.execPath, [serverScript, "--no-open"], {
      detached: true,
      stdio: "ignore",
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      windowsHide: true
    });
    child.unref();
    process.exit(0);
  }, 450);
}
