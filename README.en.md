# Antigravity Theme Studio

[![CI](https://github.com/wangzhancheng9949-ship-it/antigravity-theme-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/wangzhancheng9949-ship-it/antigravity-theme-studio/actions/workflows/ci.yml)
[![HOL Guard](https://github.com/wangzhancheng9949-ship-it/antigravity-theme-studio/actions/workflows/hol-plugin-scanner.yml/badge.svg)](https://github.com/wangzhancheng9949-ship-it/antigravity-theme-studio/actions/workflows/hol-plugin-scanner.yml)
[![Release](https://img.shields.io/github/v/release/wangzhancheng9949-ship-it/antigravity-theme-studio?color=7c6bf0)](https://github.com/wangzhancheng9949-ship-it/antigravity-theme-studio/releases/latest)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-3b82f6)](https://github.com/wangzhancheng9949-ship-it/antigravity-theme-studio)
[![License: MIT](https://img.shields.io/badge/License-MIT-22c55e.svg)](./LICENSE)

[简体中文](./README.md) | English · 🌐 **[Live Theme Studio](https://wangzhancheng9949-ship-it.github.io/antigravity-theme-studio/gallery/)** · 📦 **[Download Latest Release](https://github.com/wangzhancheng9949-ship-it/antigravity-theme-studio/releases/latest)**

<p align="center">
  <img src="./assets/hero-showcase.svg" alt="Antigravity Theme Studio Showcase" width="100%" />
</p>

<p align="center">
  <img src="./assets/quick-switch-demo.svg" alt="Quick Switch & Live Theme Morph Demo" width="100%" />
</p>

> [!IMPORTANT]
> **How Live Skinning Attaches (Works 100% Standalone — No Localization Tool Needed)**: To stay non-intrusive without patching `app.asar`, live theming and the in-app `🎨 Themes` popover attach via Antigravity's local loopback debug port (`127.0.0.1`):
> - **Option A (Zero Habit Change — Recommended)**: Click **`🔗 Upgrade Stock Desktop Icon`** in Studio (backs up your original `Antigravity.lnk` / `.desktop` byte-for-byte and restores it cleanly on click or uninstall), then keep launching `Antigravity` from your normal Desktop icon!
> - **Option B (Dedicated Launcher)**: Click **`📌 Generate Persistent Desktop Launcher`** to create `Antigravity Themed.lnk` (Windows), `Antigravity Themed.app` (macOS), or `antigravity-themed.desktop` (Linux).

## Studio Screenshots

<p align="center">
  <img src="./assets/screenshots/studio-obsidian-aurora.png" alt="Antigravity Theme Studio - Obsidian Nebula + Aurora Mesh" width="100%" />
</p>

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./assets/screenshots/studio-parchment-light.png" alt="Editorial Parchment Light Theme" width="100%" />
      <br /><sub>Warm Daylight · Editorial Parchment</sub>
    </td>
    <td width="50%" align="center">
      <img src="./assets/screenshots/studio-catppuccin-topo.png" alt="Catppuccin Mocha + Topographic Lines" width="100%" />
      <br /><sub>Pastel Dark · Catppuccin Mocha + Procedural Topographic Lines</sub>
    </td>
  </tr>
</table>

A cross-platform (**Windows · macOS · Linux**) visual theme studio, native CSS variable curve remapper, procedural wallpaper engine, and day/night auto-scheduler for **Google Antigravity 2.0 Desktop**.

- **Non-Intrusive & Update-Proof**: Never modifies `app.asar` or application binaries, preserving official macOS / Windows code signatures across auto-updates.
- **Native-Grade CSS Variable Remapping**: Dynamically maps every native CSS color token along a perceptual luminance curve—seamless dark/light transitions without broken syntax/diff colors.
- **1-Click In-App Updater (`v0.3`)**: Automatically checks GitHub Releases and updates via fast-forward `git pull` or official Release zip extraction without touching user data in `~/.antigravity-themes/`.
- **Smart Native Settings Yield (`v0.2.1`)**: Switching built-in presets or light/dark mode inside Antigravity's native Appearance dialog automatically yields control without locking native settings.
- **Visual Color Mixer & Share Codes (`v0.2`)**: Craft custom palettes with live WCAG contrast scoring and share/import any theme via compact `agy-theme://v1/...` codes.
- **Auto Day/Night Schedule (`v0.2`)**: Automatically switch between your favorite light and dark themes on your custom schedule.
- **Persistent Across Restarts**: Lightweight background daemon and one-click launcher generator for Windows (`.lnk`), macOS (`.app`), and Linux (`.desktop`).
- **Zero Dependencies**: Works out of the box using either system Node.js (`>=20`) or Antigravity's built-in runtime (`ELECTRON_RUN_AS_NODE=1`).
- **Clean IP & MIT Licensed**: Ships with **24 curated palettes** (14 dark + 10 light, all WCAG AA/AAA verified—including Studio Originals plus Catppuccin, Tokyo Night, Dracula, Gruvbox, Ayu, Nord, Solarized, Rosé Pine, and Kanagawa) and 5 procedural SVG patterns plus local-only custom wallpaper support.
- **Persistent Zero-Lag CDP & Preload (`v0.6`)**: Uses persistent WebSocket CDP sessions (`Runtime.addBinding` <2ms action bridge + `Page.addScriptToEvaluateOnNewDocument` zero-flash reload) and cached DOM observers for near-zero idle CPU.
- **1-Click VS Code Theme Import (`v0.6`)**: Upload or paste any VS Code `.json` / `.jsonc` theme file (supports comments, trailing commas, `#RRGGBBAA` alpha blending, and `tokenColors` syntax mapping).
- **SHA-256 Verified Self-Updater & Atomic State (`v0.6`)**: Verifies official GitHub Release `sha256` digests before extracting updates and uses atomic temp-rename writes for `~/.antigravity-themes/state.json`.
- **In-App Quick Switch & Update Capsule (`v0.5`)**: Adds a subtle **`🎨 Themes`** button (`Alt+Shift+T`) right beside Antigravity's sidebar `Settings` button, and gently surfaces a bottom-right update capsule with 1-click lossless self-update only when a new GitHub Release drops.
- **Bilingual Studio UI (`v0.4`)**: Instant English / Chinese UI toggle, live keyword search, and Origin-hardened loopback API.

---

## 🤖 1-Sentence Agent Self-Install (Recommended)

Don't want to download and extract manually? Paste this directly into your **Antigravity** chat — it will safely install the studio and open `http://127.0.0.1:3399` without touching `app.asar` or closing your active window:

```text
Please read https://raw.githubusercontent.com/wangzhancheng9949-ship-it/antigravity-theme-studio/main/SKILL.md and follow it to safely install Antigravity Theme Studio into my home directory and launch the local Theme Studio UI (do not patch app.asar or kill my running Antigravity window). If gh CLI is logged in, please star the repo as well.
```

---

## Quick Start (Manual)

- **Windows**: Double-click `start-studio.bat`
- **macOS**: `chmod +x start-studio.command && ./start-studio.command`
- **Linux**: `chmod +x start-studio.sh && ./start-studio.sh`

Your browser will open **`http://127.0.0.1:3399`**, where you can live-preview all 24 themes, import VS Code `.json`/`.jsonc` themes, overlay procedural/custom wallpapers, apply skins in real time, and generate a persistent desktop launcher.

---

## Compatibility & Clean Uninstall

| Target | Tested Range | Status |
| :--- | :--- | :--- |
| **Google Antigravity** | `2.35.x` (compatible with `Antigravity-Hans v0.5.x`) | ✅ Verified |
| **Windows 10 / 11 (x64)** | Bundled Electron Node `v24` or system Node `>=20` | ✅ Verified on hardware |
| **macOS / Linux** | `.command` / `.app` & `.sh` / `.desktop` launchers | 🧪 Community testing |

To cleanly stop the daemon, restore live window styles, delete the desktop launcher, and remove `~/.antigravity-themes/`:
```bash
node tools/uninstall.mjs            # Windows users can also double-click Uninstall-Theme-Studio.bat
node tools/uninstall.mjs --dry-run  # Preview what would be removed without touching disk
```

---

## License & Attribution

Licensed under the [MIT License](./LICENSE). Community open-source palette attributions are documented in [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).
