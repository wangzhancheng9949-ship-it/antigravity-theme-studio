#!/usr/bin/env node
/**
 * Antigravity Theme Studio — Clean Uninstaller (Windows / macOS / Linux)
 * 用法：
 *   node tools/uninstall.mjs             停止守护、清理当前窗口覆盖层、移除桌面启动器并删除 ~/.antigravity-themes
 *   node tools/uninstall.mjs --dry-run   仅列出将被停止和删除的项目，不做任何实际修改
 *   node tools/uninstall.mjs --keep-data 卸载启动器与守护进程，但保留自定义主题数据目录
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  USER_STATE_DIR,
  DAEMON_LOCK_FILE,
  CANDIDATE_CDP_PORTS,
  getLauncherPaths,
  restoreStockShortcuts
} from "./platform.mjs";
import { buildFullCleanupExpression } from "./skin-runtime.js";

function evalInPageOnce(wsUrl, expression) {
  return new Promise((resolve) => {
    const ws = new WebSocket(wsUrl);
    const timer = setTimeout(() => {
      try { ws.close(); } catch {}
      resolve(false);
    }, 1800);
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
          resolve(true);
        }
      } catch {
        clearTimeout(timer);
        ws.close();
        resolve(false);
      }
    });
    ws.addEventListener("error", () => {
      clearTimeout(timer);
      resolve(false);
    });
  });
}

export async function runUninstall({
  dryRun = false,
  keepData = false,
  skipLiveCdp = false,
  homeDir = os.homedir(),
  stateDir = USER_STATE_DIR
} = {}) {
  const lockFile = path.join(stateDir, "daemon.pid");
  const actions = [];

  // 1. 检查并停止后台守护进程
  if (fs.existsSync(lockFile)) {
    const pid = Number(fs.readFileSync(lockFile, "utf8").trim());
    let alive = false;
    if (pid > 0 && pid !== process.pid) {
      try {
        process.kill(pid, 0);
        alive = true;
      } catch {}
    }
    if (alive) {
      if (!dryRun) {
        try { process.kill(pid, "SIGTERM"); } catch {}
      }
      actions.push({ type: "daemon", target: `PID ${pid}`, status: dryRun ? "would-stop" : "stopped" });
    }
    if (!dryRun) {
      try { fs.unlinkSync(lockFile); } catch {}
    }
  } else {
    actions.push({ type: "daemon", target: lockFile, status: "not-running" });
  }

  // 1.5 关闭后台可能正在运行的本地工坊 HTTP 服务（释放目录句柄）
  if (!skipLiveCdp) {
    try {
      if (!dryRun) {
        await fetch("http://127.0.0.1:3399/api/shutdown", {
          method: "POST",
          signal: AbortSignal.timeout(700)
        });
        actions.push({ type: "studio-server", target: "127.0.0.1:3399", status: "stopped" });
      }
    } catch {}
  }

  // 2. 在线恢复当前运行中的 Antigravity 窗口原生外观并移除 HUD
  if (!skipLiveCdp) {
    let cleanedPages = 0;
    for (const port of CANDIDATE_CDP_PORTS) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json/list`, {
          signal: AbortSignal.timeout(500)
        });
        if (!res.ok) continue;
        const list = await res.json();
        const pages = list.filter((p) => p.type === "page" && p.webSocketDebuggerUrl);
        if (pages.length > 0) {
          if (dryRun) {
            cleanedPages += pages.length;
          } else {
            const cleanExpr = buildFullCleanupExpression();
            for (const p of pages) {
              if (await evalInPageOnce(p.webSocketDebuggerUrl, cleanExpr)) cleanedPages++;
            }
          }
          break;
        }
      } catch {}
    }
    actions.push({
      type: "live-window-cleanup",
      target: `${cleanedPages} page(s)`,
      status: cleanedPages > 0 ? (dryRun ? "would-clean" : "cleaned") : "no-cdp-window"
    });
  }

  // 2.5 逐字节无损还原曾接管的官方原版桌面快捷方式
  const restoredRes = restoreStockShortcuts({ stateDir, dryRun });
  for (const r of restoredRes.restored) {
    actions.push({
      type: "stock-shortcut",
      target: r.originalPath,
      status: r.status
    });
  }

  // 3. 移除桌面/应用菜单启动器
  for (const launcher of getLauncherPaths(homeDir)) {
    if (fs.existsSync(launcher)) {
      if (!dryRun) {
        fs.rmSync(launcher, { recursive: true, force: true });
      }
      actions.push({ type: "launcher", target: launcher, status: dryRun ? "would-remove" : "removed" });
    } else {
      actions.push({ type: "launcher", target: launcher, status: "not-present" });
    }
  }

  // 4. 移除用户状态与缓存目录 ~/.antigravity-themes
  if (!keepData) {
    if (fs.existsSync(stateDir)) {
      if (!dryRun) {
        fs.rmSync(stateDir, { recursive: true, force: true });
      }
      actions.push({ type: "state-dir", target: stateDir, status: dryRun ? "would-remove" : "removed" });
    } else {
      actions.push({ type: "state-dir", target: stateDir, status: "not-present" });
    }
  } else {
    if (!dryRun && fs.existsSync(stateDir)) {
      for (const scriptName of [
        "launch-themed.ps1",
        "launch-themed.vbs",
        "launch-themed.sh",
        "launch-stock-themed.ps1",
        "launch-stock-themed.vbs",
        "launch-stock-themed.sh"
      ]) {
        try { fs.unlinkSync(path.join(stateDir, scriptName)); } catch {}
      }
    }
    actions.push({ type: "state-dir", target: stateDir, status: "kept" });
  }

  return { ok: true, dryRun, actions };
}

const isDirectCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
import { fileURLToPath } from "node:url";

if (isDirectCli) {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const keepData = args.includes("--keep-data");
  const skipLiveCdp = args.includes("--skip-cdp");
  const asJson = args.includes("--json");

  runUninstall({ dryRun, keepData, skipLiveCdp }).then((report) => {
    if (asJson) {
      console.log(JSON.stringify(report, null, 2));
      return;
    }
    console.log(dryRun ? "=== Antigravity Theme Studio 卸载预检 (Dry Run) ===" : "=== Antigravity Theme Studio 已完成清理 ===");
    for (const item of report.actions) {
      console.log(`  [${item.status}] ${item.type}: ${item.target}`);
    }
    if (!dryRun) {
      console.log("提示：客户端本身的任何官方文件从未被修改；现在直接删除本工具文件夹即可彻底移除。");
    }
  });
}
