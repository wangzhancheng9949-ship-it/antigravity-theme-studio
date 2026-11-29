#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { PROJECT_ROOT } from "./platform.mjs";

const themesPath = path.join(PROJECT_ROOT, "themes", "themes.json");
const outPath = path.join(PROJECT_ROOT, "gallery", "themes-data.js");

const { themes } = JSON.parse(fs.readFileSync(themesPath, "utf8"));
const jsContent = [
  "/**",
  " * Auto-generated from themes/themes.json via `npm run sync`.",
  " * Provides zero-fetch fallback for GitHub Pages and offline file:// usage.",
  " */",
  `globalThis.AGY_BUILTIN_THEMES = ${JSON.stringify(themes, null, 2)};`,
  ""
].join("\n");

fs.writeFileSync(outPath, jsContent, "utf8");
console.log(`Synced ${themes.length} themes into gallery/themes-data.js`);
