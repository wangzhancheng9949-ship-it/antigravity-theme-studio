/**
 * Antigravity Native-Grade Theme & HUD Runtime (Cross-Platform)
 * 核心能力：
 *   - 动态重映射页面原生 CSS 颜色变量，并同步生成深浅协调的代码块语法高亮色板。
 *   - 内置 5 款 100% 原创数学程序化 SVG 纹理壁纸 + 支持用户本机自定义图片（含浓度与高斯模糊调节）。
 *   - 原生外观设置通用自动礼让（基于设置弹窗交互 + DOM/Storage 变化检测，不依赖写死预设白名单）。
 *   - 无侵入客户端 HUD：缓存「设置」锚点节点 + 节流观察器（零全页定时扫描），优先走 CDP Runtime.addBinding 毫秒级通信。
 */

function buildProceduralSvgDataUrl(wallpaperId, accentHex, fgHex, isDark) {
  const enc = (svg) => `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  const strokeAlpha = isDark ? 0.16 : 0.13;

  if (wallpaperId === "aurora-mesh") {
    return enc(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice">
      <defs>
        <radialGradient id="g1" cx="20%" cy="18%" r="55%">
          <stop offset="0%" stop-color="${accentHex}" stop-opacity="0.65"/>
          <stop offset="100%" stop-color="${accentHex}" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="g2" cx="82%" cy="22%" r="50%">
          <stop offset="0%" stop-color="#6366f1" stop-opacity="0.45"/>
          <stop offset="100%" stop-color="#6366f1" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="g3" cx="65%" cy="85%" r="55%">
          <stop offset="0%" stop-color="#14b8a6" stop-opacity="0.35"/>
          <stop offset="100%" stop-color="#14b8a6" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="1200" height="800" fill="url(#g1)"/>
      <rect width="1200" height="800" fill="url(#g2)"/>
      <rect width="1200" height="800" fill="url(#g3)"/>
    </svg>`);
  }

  if (wallpaperId === "topo-lines") {
    return enc(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400" viewBox="0 0 600 400">
      <g fill="none" stroke="${accentHex}" stroke-opacity="${strokeAlpha}" stroke-width="1.2">
        <path d="M-50 80 C 120 20, 260 150, 650 60"/>
        <path d="M-50 140 C 150 70, 300 210, 650 120"/>
        <path d="M-50 200 C 180 130, 320 270, 650 190"/>
        <path d="M-50 270 C 160 210, 350 340, 650 260"/>
        <path d="M-50 340 C 200 280, 380 390, 650 330"/>
        <ellipse cx="440" cy="140" rx="110" ry="52"/>
        <ellipse cx="440" cy="140" rx="64" ry="28"/>
      </g>
    </svg>`);
  }

  if (wallpaperId === "dot-matrix") {
    return enc(`<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">
      <circle cx="14" cy="14" r="1.35" fill="${fgHex}" fill-opacity="${isDark ? 0.22 : 0.18}"/>
    </svg>`);
  }

  if (wallpaperId === "cyber-grid") {
    return enc(`<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44" viewBox="0 0 44 44">
      <path d="M 44 0 L 0 0 0 44" fill="none" stroke="${accentHex}" stroke-opacity="${isDark ? 0.18 : 0.14}" stroke-width="0.9"/>
    </svg>`);
  }

  if (wallpaperId === "zen-waves") {
    return enc(`<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40" viewBox="0 0 80 40">
      <g fill="none" stroke="${accentHex}" stroke-opacity="${isDark ? 0.16 : 0.13}" stroke-width="1.1">
        <path d="M 0 40 A 40 40 0 0 1 80 40"/>
        <path d="M 14 40 A 26 26 0 0 1 66 40"/>
        <path d="M 28 40 A 12 12 0 0 1 52 40"/>
      </g>
    </svg>`);
  }

  return "";
}

function resolveSyntaxColors(theme) {
  const isDark = theme.mode === "dark";
  const defaults = isDark
    ? {
        comment: "#7F8799",
        keyword: theme.native.accent || "#C6A0F6",
        string: "#8BD5A0",
        number: "#F5A97F",
        function: "#8AADF4",
        type: "#EED49F",
        variable: theme.native.foreground || "#E6EDF3"
      }
    : {
        comment: "#6E7785",
        keyword: theme.native.accent || "#7C3AED",
        string: "#1E6F43",
        number: "#B45309",
        function: "#1D4ED8",
        type: "#7E22CE",
        variable: theme.native.foreground || "#1F2328"
      };
  return { ...defaults, ...(theme.syntax || {}) };
}

export function computeThemeSignature(options) {
  const {
    theme,
    enhanced = true,
    wallpaperId = "none",
    wallpaperOpacity = 0.14,
    wallpaperBlur = 0,
    customWallpaperLen = 0
  } = options;
  const synKey = theme.syntax ? Object.values(theme.syntax).join("") : "auto";
  return `v2.3|${theme.id}|${enhanced ? 1 : 0}|${wallpaperId}|${wallpaperOpacity}|${wallpaperBlur}|${customWallpaperLen}|${synKey}`;
}

export function buildCheckSignatureExpression(expectedSig) {
  return `(() => {
    if (window.__agyYieldedToNative) return "YIELDED";
    const el = document.getElementById("antigravity-theme-studio-v2");
    return Boolean(el && el.getAttribute("data-sig") === ${JSON.stringify(expectedSig)});
  })()`;
}

export function buildPageApplyExpression(options) {
  const {
    theme,
    enhanced = true,
    wallpaperId = "none",
    wallpaperOpacity = 0.14,
    wallpaperBlur = 0,
    customWallpaperDataUrl = ""
  } = options;

  const isDark = theme.mode === "dark";
  let resolvedWallpaperUrl = "";
  let bgRepeat = "no-repeat";
  let bgSize = "cover";

  if (wallpaperId === "custom" && customWallpaperDataUrl) {
    resolvedWallpaperUrl = customWallpaperDataUrl;
  } else if (wallpaperId && wallpaperId !== "none" && wallpaperId !== "custom") {
    resolvedWallpaperUrl = buildProceduralSvgDataUrl(wallpaperId, theme.native.accent, theme.native.foreground, isDark);
    if (wallpaperId === "dot-matrix") {
      bgRepeat = "repeat";
      bgSize = "28px 28px";
    } else if (wallpaperId === "cyber-grid") {
      bgRepeat = "repeat";
      bgSize = "44px 44px";
    } else if (wallpaperId === "zen-waves") {
      bgRepeat = "repeat";
      bgSize = "80px 40px";
    } else if (wallpaperId === "topo-lines") {
      bgRepeat = "repeat";
      bgSize = "600px 400px";
    }
  }

  const sig = computeThemeSignature({
    theme,
    enhanced,
    wallpaperId,
    wallpaperOpacity,
    wallpaperBlur,
    customWallpaperLen: customWallpaperDataUrl ? customWallpaperDataUrl.length : 0
  });

  const syntax = resolveSyntaxColors(theme);

  const payload = JSON.stringify({
    theme,
    enhanced,
    sig,
    syntax,
    resolvedWallpaperUrl,
    wallpaperOpacity: Math.max(0, Math.min(0.6, Number(wallpaperOpacity) || 0.14)),
    wallpaperBlur: Math.max(0, Math.min(30, Number(wallpaperBlur) || 0)),
    bgRepeat,
    bgSize
  });

  return `(() => {
    const { theme, enhanced, sig, syntax, resolvedWallpaperUrl, wallpaperOpacity, wallpaperBlur, bgRepeat, bgSize } = ${payload};
    const STYLE_ID = "antigravity-theme-studio-v2";
    const LEGACY_IDS = ["antigravity-pro-skin-v1", "antigravity-theme-preload", STYLE_ID];

    window.__agyYieldedToNative = false;
    window.__agyApplyingLock = true;
    if (window.__agyNativeYieldObserver) {
      try { window.__agyNativeYieldObserver.disconnect(); } catch {}
      window.__agyNativeYieldObserver = null;
    }

    const root = document.documentElement;
    if (document.readyState === "loading" || !document.body || document.body.children.length === 0) {
      window.__agyApplyingLock = false;
      return { ok: false, notReady: true };
    }

    for (const id of ["antigravity-pro-skin-v1", STYLE_ID]) {
      const old = document.getElementById(id);
      if (old) old.remove();
    }

    function parseHex(hex) {
      const h = hex.replace("#", "").trim();
      return [
        parseInt(h.slice(0, 2), 16),
        parseInt(h.slice(2, 4), 16),
        parseInt(h.slice(4, 6), 16)
      ];
    }

    function relLum([r, g, b]) {
      const f = (v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    }

    function rgbToHsl([r, g, b]) {
      r /= 255; g /= 255; b /= 255;
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      let h = 0, s = 0;
      const l = (max + min) / 2;
      if (max !== min) {
        const d = max - min;
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        switch (max) {
          case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
          case g: h = ((b - r) / d + 2) / 6; break;
          case b: h = ((r - g) / d + 4) / 6; break;
        }
      }
      return [Math.round(h * 360), Math.round(s * 100), Math.round(l * 100)];
    }

    function mixRgb(c1, c2, ratio) {
      const t = Math.max(0, Math.min(1, ratio));
      return [
        Math.round(c1[0] + (c2[0] - c1[0]) * t),
        Math.round(c1[1] + (c2[1] - c1[1]) * t),
        Math.round(c1[2] + (c2[2] - c1[2]) * t)
      ];
    }

    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });

    function decodeColor(cssColor) {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "rgba(0,0,0,0)";
      ctx.fillStyle = cssColor;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2], +(d[3] / 255).toFixed(3)];
    }

    if (!window.__agyBaseSnapshot) {
      const varNames = new Set([
        "--background", "--foreground", "--card", "--card-foreground",
        "--popover", "--popover-foreground", "--primary", "--primary-foreground",
        "--secondary", "--secondary-foreground", "--muted", "--muted-foreground",
        "--accent", "--accent-foreground", "--border", "--input", "--ring",
        "--sidebar", "--sidebar-background", "--sidebar-foreground",
        "--sidebar-primary", "--sidebar-primary-foreground",
        "--sidebar-accent", "--sidebar-accent-foreground", "--sidebar-border"
      ]);

      for (const sheet of Array.from(document.styleSheets)) {
        let rules;
        try { rules = sheet.cssRules; } catch { continue; }
        if (!rules) continue;
        for (const rule of Array.from(rules)) {
          const text = rule.cssText || "";
          const matches = text.match(/--[a-zA-Z0-9_-]+/g);
          if (matches) {
            for (const m of matches) varNames.add(m);
          }
        }
      }

      const cs = getComputedStyle(root);
      const bodyCs = getComputedStyle(document.body);
      const baseBgRgba = decodeColor(cs.getPropertyValue("--background").trim() || bodyCs.backgroundColor || "#ffffff");
      const baseFgRgba = decodeColor(cs.getPropertyValue("--foreground").trim() || bodyCs.color || "#111111");

      const vars = [];
      const hslTripletRe = /^\\d+(\\.\\d+)?\\s+\\d+(\\.\\d+)?%\\s+\\d+(\\.\\d+)?%(\\s*\\/\\s*[\\d.%]+)?$/;

      for (const name of varNames) {
        if (/font|size|radius|space|spacing|width|height|shadow|z-|duration|ease|line|tracking|opacity/i.test(name)) {
          continue;
        }
        const raw = cs.getPropertyValue(name).trim();
        if (!raw) continue;

        let format = null;
        let rgba = null;
        if (hslTripletRe.test(raw)) {
          format = "hsl-triplet";
          rgba = decodeColor("hsl(" + raw + ")");
        } else if (CSS.supports("color", raw)) {
          format = "css-color";
          rgba = decodeColor(raw);
        }
        if (format && rgba) {
          vars.push({ name, raw, format, rgba });
        }
      }

      if (vars.length < 5) {
        window.__agyApplyingLock = false;
        return { ok: false, notReady: true };
      }

      window.__agyBaseSnapshot = {
        baseBg: baseBgRgba,
        baseFg: baseFgRgba,
        vars
      };
    }

    const preloadEl = document.getElementById("antigravity-theme-preload");
    if (preloadEl) preloadEl.remove();

    const snap = window.__agyBaseSnapshot;
    const baseBgLum = relLum(snap.baseBg);
    const baseFgLum = relLum(snap.baseFg);
    const baseSpan = Math.max(0.15, Math.abs(baseFgLum - baseBgLum));

    const targetIsDark = theme.mode === "dark";
    const tBg = parseHex(theme.native.background);
    const tFg = parseHex(theme.native.foreground);
    const tAccent = parseHex(theme.native.accent);
    const tSidebar = parseHex(enhanced ? theme.enhanced.sidebarBg : theme.native.background);
    const tCard = parseHex(enhanced ? theme.enhanced.cardBg : theme.native.background);
    const accentOnText = relLum(tAccent) > 0.42 ? [20, 20, 24] : [255, 255, 255];

    function formatOut(rgb, alpha, format) {
      if (format === "hsl-triplet") {
        const [h, s, l] = rgbToHsl(rgb);
        return alpha < 0.995 ? \`\${h} \${s}% \${l}% / \${alpha}\` : \`\${h} \${s}% \${l}%\`;
      }
      return alpha < 0.995
        ? \`rgba(\${rgb[0]}, \${rgb[1]}, \${rgb[2]}, \${alpha})\`
        : \`rgb(\${rgb[0]}, \${rgb[1]}, \${rgb[2]})\`;
    }

    const mappedLines = [];
    for (const v of snap.vars) {
      const n = v.name.toLowerCase();
      const [r, g, b, a] = v.rgba;
      if (a === 0) continue;
      if (/syntax|token|hljs|prism|shiki|diff|add|del|error|danger|destructive|success|warn|chart/i.test(n)) {
        continue;
      }

      const [, sat] = rgbToHsl([r, g, b]);
      let outRgb = null;
      let outAlpha = a;

      if (n === "--background" || n === "--bg" || n === "--canvas") {
        outRgb = tBg;
      } else if (n === "--foreground" || n === "--text" || n === "--card-foreground" || n === "--popover-foreground" || n === "--sidebar-foreground") {
        outRgb = tFg;
      } else if (n.includes("sidebar") && (n.includes("bg") || n === "--sidebar" || n === "--sidebar-background")) {
        outRgb = tSidebar;
      } else if (n === "--card" || n === "--popover" || n === "--dialog") {
        outRgb = tCard;
      } else if (n === "--primary" || n === "--ring" || n === "--sidebar-primary" || n.includes("brand")) {
        outRgb = tAccent;
      } else if (n === "--primary-foreground" || n === "--sidebar-primary-foreground") {
        outRgb = accentOnText;
      } else if (sat >= 26) {
        const [hue] = rgbToHsl([r, g, b]);
        const isSemanticStatus = (hue <= 22 || hue >= 345) || (hue >= 35 && hue <= 65) || (hue >= 95 && hue <= 160);
        if (!isSemanticStatus) outRgb = tAccent;
        else continue;
      } else {
        if (a < 0.85) {
          const lum = relLum([r, g, b]);
          outRgb = Math.abs(lum - baseFgLum) <= Math.abs(lum - baseBgLum) ? tFg : tBg;
        } else {
          const lum = relLum([r, g, b]);
          const t = Math.max(0, Math.min(1, Math.abs(lum - baseBgLum) / baseSpan));
          if (t <= 0.07) outRgb = mixRgb(tBg, tSidebar, t / 0.07);
          else if (t <= 0.16) outRgb = mixRgb(tSidebar, mixRgb(tCard, tFg, 0.08), (t - 0.07) / 0.09);
          else outRgb = mixRgb(tCard, tFg, (t - 0.08) / 0.92);
        }
      }

      if (outRgb) {
        mappedLines.push(\`  \${v.name}: \${formatOut(outRgb, outAlpha, v.format)} !important;\`);
      }
    }

    const borderCss = \`rgba(\${tFg[0]}, \${tFg[1]}, \${tFg[2]}, \${targetIsDark ? 0.10 : 0.09})\`;
    const subtleCodeBg = \`rgba(\${tFg[0]}, \${tFg[1]}, \${tFg[2]}, \${targetIsDark ? 0.08 : 0.06})\`;
    const radius = enhanced ? theme.enhanced.radius : "10px";
    const glowAlpha = targetIsDark ? 0.10 : 0.07;
    const ambientGlow = enhanced
      ? \`radial-gradient(ellipse 75% 38% at 55% -6%, rgba(\${tAccent[0]}, \${tAccent[1]}, \${tAccent[2]}, \${glowAlpha}), transparent 70%)\`
      : "none";

    const wallpaperLayerCss = resolvedWallpaperUrl
      ? \`body::after {
          content: "";
          position: fixed;
          inset: 0;
          pointer-events: none;
          z-index: 9998;
          background-image: url("\${resolvedWallpaperUrl}");
          background-repeat: \${bgRepeat};
          background-size: \${bgSize};
          background-position: center;
          opacity: \${wallpaperOpacity};
          \${wallpaperBlur > 0 ? \`filter: blur(\${wallpaperBlur}px); transform: scale(1.04);\` : ""}
        }\`
      : "";

    const syntaxCss = \`
      :root {
        --shiki-foreground: \${syntax.variable} !important;
        --shiki-background: \${enhanced ? theme.enhanced.codeBg : theme.native.background} !important;
        --shiki-token-constant: \${syntax.number} !important;
        --shiki-token-string: \${syntax.string} !important;
        --shiki-token-comment: \${syntax.comment} !important;
        --shiki-token-keyword: \${syntax.keyword} !important;
        --shiki-token-parameter: \${syntax.variable} !important;
        --shiki-token-function: \${syntax.function} !important;
        --shiki-token-string-expression: \${syntax.string} !important;
        --shiki-token-punctuation: \${theme.native.foreground} !important;
      }
      pre, pre code {
        color: \${theme.native.foreground} !important;
      }
      pre .hljs-comment, pre .hljs-quote, pre .token.comment, pre .token.prolog, pre .token.doctype {
        color: \${syntax.comment} !important;
      }
      pre .hljs-keyword, pre .hljs-selector-tag, pre .token.keyword, pre .token.operator, pre .token.atrule {
        color: \${syntax.keyword} !important;
      }
      pre .hljs-string, pre .hljs-regexp, pre .token.string, pre .token.char, pre .token.attr-value {
        color: \${syntax.string} !important;
      }
      pre .hljs-number, pre .hljs-literal, pre .token.number, pre .token.boolean, pre .token.constant {
        color: \${syntax.number} !important;
      }
      pre .hljs-title, pre .hljs-function, pre .token.function, pre .token.method {
        color: \${syntax.function} !important;
      }
      pre .hljs-type, pre .hljs-built_in, pre .hljs-class, pre .token.class-name, pre .token.builtin {
        color: \${syntax.type} !important;
      }
    \`;

    const cssText = [
      \`:root, html, body, .dark, .light, [data-theme] {\`,
      \`  color-scheme: \${targetIsDark ? "dark" : "light"} !important;\`,
      ...mappedLines,
      \`}\`,
      \`html, body {\`,
      \`  background-color: \${theme.native.background} !important;\`,
      \`  color: \${theme.native.foreground} !important;\`,
      \`}\`,
      enhanced ? \`body::before {
        content: "";
        position: fixed;
        inset: 0;
        pointer-events: none;
        z-index: 9999;
        background: \${ambientGlow};
      }\` : "",
      wallpaperLayerCss,
      \`pre {\`,
      \`  background-color: \${enhanced ? theme.enhanced.codeBg : theme.native.background} !important;\`,
      \`  border: 1px solid \${borderCss} !important;\`,
      \`  border-radius: \${radius} !important;\`,
      \`}\`,
      \`:not(pre) > code {\`,
      \`  background-color: \${subtleCodeBg} !important;\`,
      \`  color: inherit !important;\`,
      \`  border-radius: 5px !important;\`,
      \`}\`,
      syntaxCss,
      \`::-webkit-scrollbar { width: 7px; height: 7px; }\`,
      \`::-webkit-scrollbar-thumb {\`,
      \`  background: rgba(\${tFg[0]}, \${tFg[1]}, \${tFg[2]}, 0.20) !important;\`,
      \`  border-radius: 999px !important;\`,
      \`}\`,
      \`::-webkit-scrollbar-thumb:hover {\`,
      \`  background: rgba(\${tAccent[0]}, \${tAccent[1]}, \${tAccent[2]}, 0.55) !important;\`,
      \`}\`
    ].join("\\n");

    const styleEl = document.createElement("style");
    styleEl.id = STYLE_ID;
    styleEl.setAttribute("data-sig", sig);
    styleEl.textContent = cssText;
    document.head.appendChild(styleEl);

    const notifyDaemonYield = () => {
      const action = { type: "yield-native", ts: Date.now() };
      if (typeof window.__agyStudioAction === "function") {
        try { window.__agyStudioAction(JSON.stringify(action)); return; } catch {}
      }
      window.__agyPendingAction = action;
    };

    const yieldToNative = () => {
      if (window.__agyApplyingLock || window.__agyYieldedToNative) return;
      window.__agyYieldedToNative = true;
      const cur = document.getElementById(STYLE_ID);
      if (cur) cur.remove();
      if (window.__agyNativeYieldObserver) {
        try { window.__agyNativeYieldObserver.disconnect(); } catch {}
        window.__agyNativeYieldObserver = null;
      }
      window.__agyBaseSnapshot = null;
      notifyDaemonYield();
    };

    if (!window.__agyInteractionHooked) {
      window.__agyInteractionHooked = true;
      window.__agyLastUserInputAt = 0;
      window.__agyLastDialogActionAt = 0;

      const markInput = (ev) => {
        if (ev && ev.target && ev.target.closest && ev.target.closest("#agy-theme-studio-hud")) return;
        window.__agyLastUserInputAt = Date.now();
        if (
          ev &&
          ev.target &&
          ev.target.closest &&
          ev.target.closest('[role="dialog"], [data-radix-popper-content-wrapper], [role="listbox"], [role="menu"]')
        ) {
          window.__agyLastDialogActionAt = Date.now();
        }
      };
      window.addEventListener("pointerdown", markInput, true);
      window.addEventListener("keydown", markInput, true);

      try {
        const proto = Object.getPrototypeOf(window.localStorage);
        if (proto && !proto.__agyThemeYieldHooked) {
          const origSetItem = proto.setItem;
          Object.defineProperty(proto, "__agyThemeYieldHooked", { value: true });
          proto.setItem = function(k, v) {
            origSetItem.call(this, k, v);
            if (
              this === window.localStorage &&
              !window.__agyApplyingLock &&
              Date.now() - (window.__agyLastUserInputAt || 0) < 2500 &&
              /theme|preset|appearance|color[-_]?scheme|contrast/i.test(String(k)) &&
              !String(k).startsWith("agy_")
            ) {
              yieldToNative();
            }
          };
        }
      } catch {}

      // 外观预设礼让检测：仅当当前打开的弹窗确认为「外观 / Appearance」设置面板（存在背景色/前景色或预设字样）时，
      // 点击预设下拉项或输入 #RRGGBB 色值才触发礼让，避免误伤命令面板、模型选择器等普通弹窗！
      const isAppearanceDialogOpen = () => {
        const dlg = document.querySelector('[role="dialog"]');
        if (!dlg) return false;
        const txt = dlg.textContent || "";
        return (txt.includes("背景色") && txt.includes("前景色")) ||
          (txt.includes("Background") && txt.includes("Foreground"));
      };

      window.addEventListener("click", (ev) => {
        if (window.__agyApplyingLock) return;
        if (ev.target && ev.target.closest && ev.target.closest("#agy-theme-studio-hud")) return;
        if (!isAppearanceDialogOpen()) return;

        const optionEl = ev.target && ev.target.closest
          ? ev.target.closest('[role="option"], [role="menuitemradio"]')
          : null;
        if (optionEl) {
          const txt = (optionEl.textContent || "").trim();
          const isFontOrSize = /^\\d+\\s*px$/i.test(txt) || /sans|mono|serif|consolas|fira|cascadia|menlo|inter/i.test(txt);
          if (txt && !isFontOrSize) {
            yieldToNative();
          }
        }
      }, true);

      window.addEventListener("input", (ev) => {
        if (window.__agyApplyingLock) return;
        const t = ev.target;
        if (t && t.tagName === "INPUT" && isAppearanceDialogOpen()) {
          const val = String(t.value || "").trim();
          if (t.type === "color" || /^#[0-9A-Fa-f]{6}$/.test(val)) {
            yieldToNative();
          }
        }
      }, true);
    }

    setTimeout(() => {
      window.__agyApplyingLock = false;
      const getInlineColorKey = () => [
        root.style.getPropertyValue("--background"),
        root.style.getPropertyValue("--foreground"),
        root.style.getPropertyValue("--primary"),
        root.style.getPropertyValue("--accent"),
        root.style.colorScheme
      ].join("|");

      const rootAttrSnap = {
        cls: root.className,
        dt: root.getAttribute("data-theme"),
        colors: getInlineColorKey()
      };
      const obs = new MutationObserver(() => {
        if (window.__agyApplyingLock) return;
        const nextColors = getInlineColorKey();
        const themeChanged =
          root.className !== rootAttrSnap.cls ||
          root.getAttribute("data-theme") !== rootAttrSnap.dt ||
          nextColors !== rootAttrSnap.colors;
        rootAttrSnap.cls = root.className;
        rootAttrSnap.dt = root.getAttribute("data-theme");
        rootAttrSnap.colors = nextColors;
        if (themeChanged && Date.now() - (window.__agyLastUserInputAt || 0) < 2500) {
          yieldToNative();
        }
      });
      obs.observe(root, { attributes: true, attributeFilter: ["class", "data-theme", "style"] });
      window.__agyNativeYieldObserver = obs;
    }, 350);

    return { ok: true, mappedVars: mappedLines.length, sig };
  })()`;
}

/**
 * 供 Page.addScriptToEvaluateOnNewDocument 使用的首帧预注入脚本：
 * 在 HTML 解析首帧立即铺上目标底色消除刷新闪白，并在 DOMContentLoaded 时无缝挂载完整皮肤与 HUD。
 */
export function buildPreloadBootstrapExpression({ themeOptions = null, hudOptions = null } = {}) {
  const fullThemeExpr = themeOptions && themeOptions.theme ? buildPageApplyExpression(themeOptions) : null;
  const fullHudExpr = hudOptions ? buildHudMountExpression(hudOptions) : null;
  const earlyBg = themeOptions?.theme?.native?.background || null;
  const earlyFg = themeOptions?.theme?.native?.foreground || null;
  const earlyMode = themeOptions?.theme?.mode || null;

  return `(() => {
    try {
      if (${JSON.stringify(earlyBg)}) {
        const pre = document.createElement("style");
        pre.id = "antigravity-theme-preload";
        pre.textContent = \`html, body { background-color: \${${JSON.stringify(earlyBg)}} !important; color: \${${JSON.stringify(earlyFg)}} !important; color-scheme: \${${JSON.stringify(earlyMode)}} !important; }\`;
        (document.head || document.documentElement).appendChild(pre);
      }
    } catch {}
    const boot = () => {
      try { ${fullThemeExpr ? `${fullThemeExpr};` : ""} } catch {}
      try { ${fullHudExpr ? `${fullHudExpr};` : ""} } catch {}
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", boot, { once: true });
    } else {
      boot();
    }
  })()`;
}

export function buildPageResetExpression() {
  return `(() => {
    if (window.__agyNativeYieldObserver) {
      try { window.__agyNativeYieldObserver.disconnect(); } catch {}
      window.__agyNativeYieldObserver = null;
    }
    window.__agyBaseSnapshot = null;
    for (const id of ["antigravity-pro-skin-v1", "antigravity-theme-preload", "antigravity-theme-studio-v2"]) {
      const el = document.getElementById(id);
      if (el) el.remove();
    }
    return { ok: true };
  })()`;
}

export function computeHudSignature({
  localVersion = "0.0.0",
  showQuickButton = true,
  activeThemeId = "",
  wallpaperId = "none",
  quickThemes = [],
  updateNotice = null,
  flashToast = null
} = {}) {
  const upKey = updateNotice
    ? `${updateNotice.latestVersion}:${updateNotice.isDemo ? "demo" : "real"}:${updateNotice.nonce || ""}`
    : "none";
  const toastKey = flashToast ? `${flashToast.id}:${flashToast.text}` : "none";
  return `hud-v3|${localVersion}|${showQuickButton ? 1 : 0}|${activeThemeId || "native"}|${wallpaperId}|${quickThemes.length}|${upKey}|${toastKey}`;
}

/**
 * 守护进程单次轻量快照检查（仅在新连接建立或重连时调用）
 */
export function buildDaemonTickExpression({
  expectedThemeSig = "",
  expectTheme = false,
  expectedHudSig = ""
} = {}) {
  return `(() => {
    if (document.readyState === "loading" || !document.body || document.body.children.length === 0) {
      return { notReady: true };
    }
    const action = window.__agyPendingAction || null;
    if (action) {
      window.__agyPendingAction = null;
    }
    let themeState = "IDLE";
    if (${JSON.stringify(Boolean(expectTheme))}) {
      if (window.__agyYieldedToNative) {
        themeState = "YIELDED";
      } else {
        const styleEl = document.getElementById("antigravity-theme-studio-v2");
        themeState = (styleEl && styleEl.getAttribute("data-sig") === ${JSON.stringify(expectedThemeSig)})
          ? "OK"
          : "NEEDS_APPLY";
      }
    }
    const hudEl = document.getElementById("agy-theme-studio-hud");
    const hudOk = Boolean(hudEl && hudEl.getAttribute("data-hud-sig") === ${JSON.stringify(expectedHudSig)});
    return { action, themeState, hudOk };
  })()`;
}

/**
 * 在 Antigravity 客户端内挂载无侵入 HUD（缓存锚点节点 + ResizeObserver/节流观察器，零定时全页 DOM 扫描）
 */
export function buildHudMountExpression(options = {}) {
  const hudSig = computeHudSignature(options);
  const payload = JSON.stringify({
    hudSig,
    localVersion: options.localVersion || "0.6.0",
    showQuickButton: options.showQuickButton !== false,
    activeThemeId: options.activeThemeId || "",
    wallpaperId: options.wallpaperId || "none",
    quickThemes: Array.isArray(options.quickThemes) ? options.quickThemes : [],
    updateNotice: options.updateNotice || null,
    flashToast: options.flashToast || null
  });

  return `(() => {
    const cfg = ${payload};
    if (!document.body) return { ok: false };

    if (typeof window.__agyCleanupHudObservers === "function") {
      try { window.__agyCleanupHudObservers(); } catch {}
    }

    const oldHud = document.getElementById("agy-theme-studio-hud");
    if (oldHud) oldHud.remove();
    const oldStyle = document.getElementById("agy-theme-studio-hud-style");
    if (oldStyle) oldStyle.remove();

    const dispatchAction = (actionObj) => {
      if (typeof window.__agyStudioAction === "function") {
        try {
          window.__agyStudioAction(JSON.stringify(actionObj));
          return;
        } catch {}
      }
      window.__agyPendingAction = actionObj;
    };

    if (!cfg.showQuickButton && !cfg.updateNotice && !cfg.flashToast) {
      const dummy = document.createElement("meta");
      dummy.id = "agy-theme-studio-hud";
      dummy.setAttribute("data-hud-sig", cfg.hudSig);
      document.head.appendChild(dummy);
      return { ok: true, mode: "minimal" };
    }

    const detectZh = () => {
      const nodes = document.querySelectorAll("button, a, [role='button'], span, div");
      for (let i = 0; i < nodes.length && i < 200; i++) {
        if (nodes[i].childElementCount > 3) continue;
        const t = (nodes[i].textContent || "").trim();
        if (t === "设置" || t === "新建对话") return true;
        if (t === "Settings" || t === "New chat" || t === "New Conversation") return false;
      }
      return /^zh/i.test(navigator.language || "");
    };
    const isZh = detectZh();

    const detectDark = () => {
      try {
        const bg = getComputedStyle(document.body).backgroundColor || "";
        const m = bg.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)/i);
        if (m) {
          const lum = (0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3])) / 255;
          return lum < 0.52;
        }
      } catch {}
      return !document.documentElement.classList.contains("light");
    };
    const isDarkUi = detectDark();
    const hudFg = isDarkUi ? "#ECEFF4" : "#18181B";
    const hudCardBg = isDarkUi ? "rgba(24, 26, 36, 0.96)" : "rgba(255, 255, 255, 0.97)";
    const hudHoverBg = isDarkUi ? "rgba(255, 255, 255, 0.11)" : "rgba(0, 0, 0, 0.07)";
    const hudShadow = isDarkUi
      ? "0 14px 36px rgba(0, 0, 0, 0.62), 0 0 0 1px rgba(124, 107, 240, 0.25)"
      : "0 12px 32px rgba(15, 23, 42, 0.16), 0 0 0 1px rgba(124, 107, 240, 0.18)";

    const styleEl = document.createElement("style");
    styleEl.id = "agy-theme-studio-hud-style";
    styleEl.textContent = \`
      #agy-theme-studio-hud {
        position: fixed;
        inset: 0;
        pointer-events: none;
        z-index: 2147482900;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
      }
      #agy-hud-quick-btn {
        position: fixed;
        pointer-events: auto;
        z-index: 2147482910;
        display: inline-flex;
        align-items: center;
        gap: 5px;
        height: 26px;
        padding: 0 9px;
        border-radius: 6px;
        border: 1px solid rgba(124, 107, 240, 0.38);
        background: rgba(124, 107, 240, 0.14);
        color: \${hudFg};
        opacity: 0.94;
        font-size: 12px;
        font-weight: 600;
        line-height: 1;
        cursor: pointer;
        user-select: none;
        transition: opacity 0.16s ease, background-color 0.16s ease, border-color 0.16s ease, transform 0.12s ease;
        white-space: nowrap;
      }
      #agy-hud-popover {
        position: fixed;
        left: 12px;
        bottom: 52px;
        width: 316px;
        max-height: min(440px, calc(100vh - 90px));
        z-index: 2147482950;
        pointer-events: auto;
        background: \${hudCardBg};
        color: \${hudFg};
        border: 1px solid rgba(124, 107, 240, 0.62);
        border-radius: 13px;
        box-shadow: \${hudShadow};
        backdrop-filter: blur(18px);
        -webkit-backdrop-filter: blur(18px);
        display: none;
        flex-direction: column;
        overflow: hidden;
        animation: agyHudSlideUp 0.16s cubic-bezier(0.16, 1, 0.3, 1);
      }
      #agy-hud-popover.open { display: flex; }
      .agy-pop-header {
        padding: 10px 12px 8px;
        border-bottom: 1px solid rgba(127, 127, 140, 0.18);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        font-size: 12.5px;
        font-weight: 650;
      }
      .agy-pop-tabs {
        display: flex;
        gap: 4px;
        padding: 7px 10px;
        border-bottom: 1px solid rgba(127, 127, 140, 0.14);
      }
      .agy-pop-tab {
        flex: 1;
        border: none;
        border-radius: 6px;
        padding: 4px 6px;
        font-size: 11.5px;
        cursor: pointer;
        background: transparent;
        color: \${hudFg};
        opacity: 0.68;
      }
      .agy-pop-tab.active {
        background: rgba(124, 107, 240, 0.22);
        opacity: 1;
        font-weight: 600;
      }
      .agy-pop-list {
        overflow-y: auto;
        max-height: 228px;
        padding: 6px 8px;
        display: flex;
        flex-direction: column;
        gap: 3px;
      }
      .agy-pop-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 6px 9px;
        border-radius: 8px;
        border: 1px solid transparent;
        background: transparent;
        color: \${hudFg};
        font-size: 12px;
        cursor: pointer;
        text-align: left;
      }
      .agy-pop-item:hover { background: \${hudHoverBg}; }
      .agy-pop-item.active {
        border-color: rgba(124, 107, 240, 0.65);
        background: rgba(124, 107, 240, 0.16);
        font-weight: 600;
      }
      .agy-pop-swatches {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        flex-shrink: 0;
      }
      .agy-pop-dot {
        width: 12px;
        height: 12px;
        border-radius: 3px;
        border: 1px solid rgba(127, 127, 140, 0.35);
      }
      .agy-pop-wps {
        padding: 7px 10px;
        border-top: 1px solid rgba(127, 127, 140, 0.14);
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .agy-pop-wp {
        border: 1px solid rgba(127, 127, 140, 0.24);
        background: transparent;
        color: \${hudFg};
        padding: 3px 7px;
        border-radius: 6px;
        font-size: 11px;
        cursor: pointer;
        opacity: 0.78;
      }
      .agy-pop-wp.active {
        border-color: rgba(124, 107, 240, 0.7);
        background: rgba(124, 107, 240, 0.2);
        opacity: 1;
        font-weight: 600;
      }
      .agy-pop-footer {
        padding: 8px 10px;
        border-top: 1px solid rgba(127, 127, 140, 0.18);
        display: flex;
        gap: 6px;
      }
      #agy-hud-quick-btn:hover {
        opacity: 1;
        background: \${hudHoverBg};
        border-color: rgba(124, 107, 240, 0.55);
      }
      #agy-hud-quick-btn:active {
        transform: scale(0.96);
      }
      #agy-hud-quick-btn.compact {
        width: 28px;
        height: 28px;
        padding: 0;
        justify-content: center;
        border-radius: 8px;
      }
      #agy-hud-quick-dot {
        width: 6px;
        height: 6px;
        border-radius: 999px;
        background: #8b5cf6;
        box-shadow: 0 0 0 2px rgba(139, 92, 246, 0.32);
        flex-shrink: 0;
      }
      #agy-hud-card-wrap {
        position: fixed;
        right: 20px;
        bottom: 62px;
        z-index: 2147483000;
        pointer-events: auto;
        display: flex;
        flex-direction: column;
        gap: 8px;
        max-width: 318px;
      }
      .agy-hud-capsule {
        background: \${hudCardBg};
        color: \${hudFg};
        border: 1px solid rgba(124, 107, 240, 0.68);
        border-radius: 12px;
        padding: 12px 14px;
        box-shadow: \${hudShadow};
        backdrop-filter: blur(16px);
        -webkit-backdrop-filter: blur(16px);
        font-size: 12.5px;
        line-height: 1.48;
        animation: agyHudSlideUp 0.22s cubic-bezier(0.16, 1, 0.3, 1);
      }
      @keyframes agyHudSlideUp {
        from { opacity: 0; transform: translateY(8px); }
        to { opacity: 1; transform: translateY(0); }
      }
      .agy-hud-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-weight: 650;
        font-size: 13px;
      }
      .agy-hud-close {
        border: none;
        background: transparent;
        color: \${hudFg};
        opacity: 0.6;
        cursor: pointer;
        font-size: 15px;
        line-height: 1;
        padding: 2px 5px;
        border-radius: 4px;
      }
      .agy-hud-close:hover { opacity: 1; background: \${hudHoverBg}; }
      .agy-hud-sub {
        margin-top: 5px;
        font-size: 11.5px;
        opacity: 0.82;
      }
      .agy-hud-actions {
        margin-top: 10px;
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }
      .agy-hud-btn-pri {
        border: none;
        background: linear-gradient(135deg, #7c6bf0, #4f7df3);
        color: #ffffff;
        padding: 5px 11px;
        border-radius: 7px;
        font-size: 11.5px;
        font-weight: 600;
        cursor: pointer;
      }
      .agy-hud-btn-pri:hover { filter: brightness(1.08); }
      .agy-hud-btn-pri:disabled { opacity: 0.68; cursor: default; }
      .agy-hud-btn-sec {
        border: 1px solid rgba(127, 127, 140, 0.35);
        background: \${hudHoverBg};
        color: \${hudFg};
        padding: 4px 10px;
        border-radius: 7px;
        font-size: 11.5px;
        cursor: pointer;
      }
      .agy-hud-btn-sec:hover { border-color: rgba(124, 107, 240, 0.55); }
      .agy-hud-btn-muted {
        border: none;
        background: transparent;
        color: \${hudFg};
        opacity: 0.62;
        font-size: 11px;
        cursor: pointer;
        padding: 3px 5px;
        margin-left: auto;
      }
      .agy-hud-btn-muted:hover { opacity: 0.95; text-decoration: underline; }
    \`;
    document.head.appendChild(styleEl);

    const hudRoot = document.createElement("div");
    hudRoot.id = "agy-theme-studio-hud";
    hudRoot.setAttribute("data-hud-sig", cfg.hudSig);

    const cardWrap = document.createElement("div");
    cardWrap.id = "agy-hud-card-wrap";

    const showMiniFeedback = (msg, durationMs = 2000) => {
      const existing = document.getElementById("agy-hud-mini-feedback");
      if (existing) existing.remove();
      const box = document.createElement("div");
      box.id = "agy-hud-mini-feedback";
      box.className = "agy-hud-capsule";
      box.style.padding = "8px 12px";
      box.textContent = msg;
      cardWrap.appendChild(box);
      setTimeout(() => { try { box.remove(); } catch {} }, durationMs);
    };

    const triggerOpenStudio = () => {
      dispatchAction({ type: "open-studio", ts: Date.now() });
      showMiniFeedback(
        isZh ? "🌐 正在浏览器打开完整调色工坊 (127.0.0.1:3399)…" : "🌐 Opening full Theme Studio (127.0.0.1:3399)…",
        2400
      );
      setTimeout(() => {
        try { window.open("http://127.0.0.1:3399", "_blank", "noopener"); } catch {}
      }, 220);
    };

    let initialSyncAnchor = null;
    let toggleQuickPopover = null;
    if (cfg.showQuickButton) {
      const qBtn = document.createElement("button");
      qBtn.id = "agy-hud-quick-btn";
      qBtn.type = "button";
      const hasNotice = Boolean(cfg.updateNotice);
      qBtn.title = isZh
        ? (hasNotice ? \`快速换肤 · 发现新版本 v\${cfg.updateNotice.latestVersion} (Alt+Shift+T)\` : "点击秒切皮肤 · Alt+Shift+T")
        : (hasNotice ? \`Quick Themes · v\${cfg.updateNotice.latestVersion} available (Alt+Shift+T)\` : "Quick Switch Themes · Alt+Shift+T");

      const iconSpan = document.createElement("span");
      iconSpan.textContent = "🎨";
      iconSpan.style.fontSize = "13px";
      const labelSpan = document.createElement("span");
      labelSpan.id = "agy-hud-quick-label";
      labelSpan.textContent = isZh ? "换肤" : "Themes";
      qBtn.appendChild(iconSpan);
      qBtn.appendChild(labelSpan);

      if (hasNotice) {
        const dot = document.createElement("span");
        dot.id = "agy-hud-quick-dot";
        qBtn.appendChild(dot);
      }

      // 构建客户端内原生级秒切皮肤弹出面板
      const popover = document.createElement("div");
      popover.id = "agy-hud-popover";
      if (window.__agyHudPopoverOpen) {
        popover.classList.add("open");
      }

      let curModeFilter = window.__agyHudModeFilter || "all";
      let curActiveId = cfg.activeThemeId || "";
      let curWpId = cfg.wallpaperId || "none";

      const popHead = document.createElement("div");
      popHead.className = "agy-pop-header";
      const popTitle = document.createElement("span");
      popTitle.textContent = isZh ? "🎨 客户端内一键换肤" : "🎨 Instant Theme Switch";
      const headRight = document.createElement("div");
      headRight.style.cssText = "display:flex;align-items:center;gap:4px;";
      const resetMiniBtn = document.createElement("button");
      resetMiniBtn.className = "agy-hud-btn-sec";
      resetMiniBtn.type = "button";
      resetMiniBtn.style.cssText = "padding:2px 7px;font-size:11px;";
      resetMiniBtn.textContent = isZh ? "↺ 原版" : "↺ Reset";
      resetMiniBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        curActiveId = "";
        renderPopList();
        dispatchAction({ type: "quick-reset", ts: Date.now() });
      });
      const popClose = document.createElement("button");
      popClose.className = "agy-hud-close";
      popClose.type = "button";
      popClose.textContent = "×";
      popClose.addEventListener("click", (e) => {
        e.stopPropagation();
        window.__agyHudPopoverOpen = false;
        popover.classList.remove("open");
      });
      headRight.appendChild(resetMiniBtn);
      headRight.appendChild(popClose);
      popHead.appendChild(popTitle);
      popHead.appendChild(headRight);

      const popTabs = document.createElement("div");
      popTabs.className = "agy-pop-tabs";
      const tabDefs = [
        ["all", isZh ? \`全部 (\${cfg.quickThemes.length})\` : \`All (\${cfg.quickThemes.length})\`],
        ["dark", isZh ? "🌙 深色" : "🌙 Dark"],
        ["light", isZh ? "☀️ 浅色" : "☀️ Light"]
      ];
      const tabEls = [];
      for (const [k, label] of tabDefs) {
        const tb = document.createElement("button");
        tb.type = "button";
        tb.className = "agy-pop-tab" + (curModeFilter === k ? " active" : "");
        tb.textContent = label;
        tb.addEventListener("click", (e) => {
          e.stopPropagation();
          curModeFilter = k;
          window.__agyHudModeFilter = k;
          for (const x of tabEls) x.el.classList.toggle("active", x.k === k);
          renderPopList();
        });
        tabEls.push({ k, el: tb });
        popTabs.appendChild(tb);
      }

      const popList = document.createElement("div");
      popList.className = "agy-pop-list";

      function renderPopList() {
        popList.textContent = "";
        const items = cfg.quickThemes.filter((t) => curModeFilter === "all" || t.mode === curModeFilter);
        for (const item of items) {
          const row = document.createElement("button");
          row.type = "button";
          row.className = "agy-pop-item" + (item.id === curActiveId ? " active" : "");
          const sw = document.createElement("span");
          sw.className = "agy-pop-swatches";
          for (const c of [item.bg, item.card, item.accent]) {
            const d = document.createElement("span");
            d.className = "agy-pop-dot";
            d.style.background = c;
            sw.appendChild(d);
          }
          const nameSpan = document.createElement("span");
          nameSpan.style.cssText = "flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;";
          nameSpan.textContent = (isZh ? item.zhName : item.name) + (item.id === curActiveId ? " ✓" : "");
          row.appendChild(sw);
          row.appendChild(nameSpan);
          row.addEventListener("click", (e) => {
            e.stopPropagation();
            curActiveId = item.id;
            renderPopList();
            dispatchAction({ type: "quick-apply", themeId: item.id, ts: Date.now() });
          });
          popList.appendChild(row);
        }
      }
      renderPopList();

      const popWps = document.createElement("div");
      popWps.className = "agy-pop-wps";
      const wpDefs = [
        ["none", isZh ? "纯色" : "Solid"],
        ["aurora-mesh", isZh ? "极光" : "Aurora"],
        ["topo-lines", isZh ? "等高线" : "Topo"],
        ["dot-matrix", isZh ? "点阵" : "Dots"],
        ["cyber-grid", isZh ? "网格" : "Grid"],
        ["zen-waves", isZh ? "青海波" : "Waves"]
      ];
      const wpEls = [];
      for (const [wk, wlabel] of wpDefs) {
        const wb = document.createElement("button");
        wb.type = "button";
        wb.className = "agy-pop-wp" + (curWpId === wk ? " active" : "");
        wb.textContent = wlabel;
        wb.addEventListener("click", (e) => {
          e.stopPropagation();
          curWpId = wk;
          for (const x of wpEls) x.el.classList.toggle("active", x.wk === wk);
          dispatchAction({ type: "quick-wallpaper", wallpaperId: wk, ts: Date.now() });
        });
        wpEls.push({ wk, el: wb });
        popWps.appendChild(wb);
      }

      const popFoot = document.createElement("div");
      popFoot.className = "agy-pop-footer";
      const openFullBtn = document.createElement("button");
      openFullBtn.type = "button";
      openFullBtn.className = "agy-hud-btn-pri";
      openFullBtn.style.cssText = "width:100%;padding:6px 10px;text-align:center;";
      openFullBtn.textContent = isZh ? "🌐 打开完整调色工坊 (自由调色 / VS Code 导入)" : "🌐 Open Full Web Studio (Mixer / VS Code Import)";
      openFullBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        window.__agyHudPopoverOpen = false;
        popover.classList.remove("open");
        triggerOpenStudio();
      });
      popFoot.appendChild(openFullBtn);

      popover.appendChild(popHead);
      popover.appendChild(popTabs);
      popover.appendChild(popList);
      popover.appendChild(popWps);
      popover.appendChild(popFoot);

      toggleQuickPopover = (forceState) => {
        const next = typeof forceState === "boolean" ? forceState : !popover.classList.contains("open");
        window.__agyHudPopoverOpen = next;
        popover.classList.toggle("open", next);
      };

      qBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (cfg.quickThemes.length > 0) {
          toggleQuickPopover();
        } else {
          triggerOpenStudio();
        }
      });

      hudRoot.appendChild(qBtn);
      hudRoot.appendChild(popover);

      let cachedSettingsEl = null;
      let cachedSidebarEl = null;
      let resizeObs = null;

      const resolveSidebarContainer = (anchorEl) => {
        const vh = window.innerHeight;
        let cur = anchorEl ? anchorEl.parentElement : null;
        while (cur && cur !== document.body) {
          const cr = cur.getBoundingClientRect();
          if (cr.left <= 6 && cr.width >= 165 && cr.width <= 440 && cr.height > vh * 0.45) {
            return cur;
          }
          cur = cur.parentElement;
        }
        return null;
      };

      const locateSettingsElementOnce = () => {
        const vh = window.innerHeight;
        const candidates = document.querySelectorAll("button, a, [role='button'], div, span");
        for (let i = 0; i < candidates.length; i++) {
          const el = candidates[i];
          if (el.id === "agy-hud-quick-btn" || el.childElementCount > 4) continue;
          const txt = (el.textContent || "").trim();
          if (!/^(⚙\\s*)?(设置|Settings)$/i.test(txt)) continue;
          const r = el.getBoundingClientRect();
          if (r.width < 16 || r.height < 14 || r.height > 56) continue;
          if (r.left > 160 || r.bottom < vh - 96) continue;
          cachedSettingsEl = (el.tagName === "SPAN" && el.parentElement) ? el.parentElement : el;
          const nextSidebar = resolveSidebarContainer(cachedSettingsEl);
          if (nextSidebar !== cachedSidebarEl) {
            cachedSidebarEl = nextSidebar;
            if (resizeObs && cachedSidebarEl) {
              try {
                resizeObs.disconnect();
                resizeObs.observe(cachedSidebarEl);
              } catch {}
            }
          }
          return cachedSettingsEl;
        }
        return null;
      };

      const syncAnchor = () => {
        if (!qBtn.isConnected) return;
        const hasModal = Boolean(document.querySelector('[role="dialog"]'));
        qBtn.style.visibility = hasModal ? "hidden" : "visible";
        if (hasModal && popover.classList.contains("open")) {
          window.__agyHudPopoverOpen = false;
          popover.classList.remove("open");
        }
        const settingsEl = (cachedSettingsEl && cachedSettingsEl.isConnected)
          ? cachedSettingsEl
          : locateSettingsElementOnce();

        if (settingsEl) {
          const sr = settingsEl.getBoundingClientRect();
          if (sr.width >= 16 && sr.left <= 160) {
            const sideEl = (cachedSidebarEl && cachedSidebarEl.isConnected)
              ? cachedSidebarEl
              : resolveSidebarContainer(settingsEl);
            const sidebarRight = sideEl ? sideEl.getBoundingClientRect().right : 0;
            if (sidebarRight >= 170) {
              qBtn.classList.remove("compact");
              labelSpan.style.display = "inline";
              const bw = qBtn.offsetWidth || (isZh ? 58 : 74);
              const bh = 26;
              const left = Math.max(sr.right + 8, sidebarRight - bw - 10);
              const top = Math.round(sr.top + (sr.height - bh) / 2);
              qBtn.style.left = left + "px";
              qBtn.style.top = top + "px";
              qBtn.style.bottom = "auto";
              return;
            }
          } else {
            cachedSettingsEl = null;
          }
        }

        qBtn.classList.add("compact");
        labelSpan.style.display = "none";
        qBtn.style.left = "12px";
        qBtn.style.top = "auto";
        qBtn.style.bottom = "48px";
      };

      let throttleTimer = null;
      const scheduleSync = () => {
        if (throttleTimer) return;
        throttleTimer = setTimeout(() => {
          throttleTimer = null;
          syncAnchor();
        }, 180);
      };

      if (typeof ResizeObserver !== "undefined") {
        resizeObs = new ResizeObserver(() => syncAnchor());
      }
      initialSyncAnchor = syncAnchor;
      window.addEventListener("resize", syncAnchor);

      const closeOnOutside = (ev) => {
        if (!popover.classList.contains("open")) return;
        if (ev.target && ev.target.closest && ev.target.closest("#agy-hud-popover, #agy-hud-quick-btn")) return;
        window.__agyHudPopoverOpen = false;
        popover.classList.remove("open");
      };
      window.addEventListener("pointerdown", closeOnOutside, true);

      const domObs = new MutationObserver(() => {
        const hasModal = Boolean(document.querySelector('[role="dialog"]'));
        qBtn.style.visibility = hasModal ? "hidden" : "visible";
        if (!cachedSettingsEl || !cachedSettingsEl.isConnected) {
          scheduleSync();
        }
      });
      domObs.observe(document.body, { childList: true, subtree: true });

      window.__agyCleanupHudObservers = () => {
        if (throttleTimer) clearTimeout(throttleTimer);
        window.removeEventListener("resize", syncAnchor);
        window.removeEventListener("pointerdown", closeOnOutside, true);
        try { domObs.disconnect(); } catch {}
        if (resizeObs) {
          try { resizeObs.disconnect(); } catch {}
        }
      };
    }

    const notice = cfg.updateNotice;
    if (notice && (notice.isDemo || window.__agySessionClosedNotice !== notice.latestVersion)) {
      const card = document.createElement("div");
      card.id = "agy-hud-update-card";
      card.className = "agy-hud-capsule";

      const head = document.createElement("div");
      head.className = "agy-hud-head";
      const titleSpan = document.createElement("span");
      titleSpan.textContent = isZh
        ? \`🎨 主题工坊有新版本 v\${notice.latestVersion}\`
        : \`🎨 Theme Studio v\${notice.latestVersion} Available\`;
      const closeBtn = document.createElement("button");
      closeBtn.className = "agy-hud-close";
      closeBtn.type = "button";
      closeBtn.textContent = "×";
      closeBtn.title = isZh ? "暂时收起" : "Close for now";
      closeBtn.addEventListener("click", () => {
        if (!notice.isDemo) {
          window.__agySessionClosedNotice = notice.latestVersion;
        }
        card.remove();
      });
      head.appendChild(titleSpan);
      head.appendChild(closeBtn);

      const sub = document.createElement("div");
      sub.className = "agy-hud-sub";
      sub.textContent = notice.isDemo
        ? (isZh
          ? \`演示预览（当前 v\${notice.currentVersion}）· 平时零打扰，仅在 GitHub 发布新版时弹出\`
          : \`Demo preview (current v\${notice.currentVersion}) · Appears only when a new release is out\`)
        : (isZh
          ? \`当前版本 v\${notice.currentVersion} · 支持客户端内一键无损热更新\`
          : \`Current v\${notice.currentVersion} · One-click lossless background update\`);

      const actions = document.createElement("div");
      actions.className = "agy-hud-actions";

      const upBtn = document.createElement("button");
      upBtn.className = "agy-hud-btn-pri";
      upBtn.type = "button";
      upBtn.textContent = isZh ? "⚡ 立即升级" : "⚡ Update Now";
      upBtn.addEventListener("click", () => {
        if (notice.isDemo) {
          upBtn.disabled = true;
          upBtn.textContent = isZh ? "✅ 演示完成" : "✅ Demo Complete";
          sub.textContent = isZh
            ? "真实新版本发布时，点此会自动校验 SHA-256 拉取新皮肤并热重载守护进程！"
            : "When a real update arrives, clicking here verifies SHA-256 and updates in the background!";
          setTimeout(() => { try { card.remove(); } catch {} }, 2400);
          return;
        }
        upBtn.disabled = true;
        upBtn.textContent = isZh ? "⏳ 正在后台升级…" : "⏳ Updating…";
        dispatchAction({ type: "self-update", ts: Date.now() });
      });

      const studioBtn = document.createElement("button");
      studioBtn.className = "agy-hud-btn-sec";
      studioBtn.type = "button";
      studioBtn.textContent = isZh ? "打开工坊" : "Open Studio";
      studioBtn.addEventListener("click", () => {
        triggerOpenStudio();
      });

      actions.appendChild(upBtn);
      actions.appendChild(studioBtn);

      if (!notice.isDemo) {
        const ignoreBtn = document.createElement("button");
        ignoreBtn.className = "agy-hud-btn-muted";
        ignoreBtn.type = "button";
        ignoreBtn.textContent = isZh ? "忽略此版" : "Ignore";
        ignoreBtn.addEventListener("click", () => {
          window.__agySessionClosedNotice = notice.latestVersion;
          dispatchAction({
            type: "dismiss-update",
            version: notice.latestVersion,
            ts: Date.now()
          });
          card.remove();
        });
        actions.appendChild(ignoreBtn);
      }

      card.appendChild(head);
      card.appendChild(sub);
      card.appendChild(actions);
      cardWrap.appendChild(card);
    }

    if (cfg.flashToast && window.__agyLastFlashToastId !== cfg.flashToast.id) {
      window.__agyLastFlashToastId = cfg.flashToast.id;
      showMiniFeedback(cfg.flashToast.text, 5200);
    }

    hudRoot.appendChild(cardWrap);
    document.body.appendChild(hudRoot);
    if (initialSyncAnchor) {
      initialSyncAnchor();
      requestAnimationFrame(initialSyncAnchor);
    }

    window.__agyToggleQuickPopover = toggleQuickPopover;
    if (!window.__agyShortcutHooked) {
      window.__agyShortcutHooked = true;
      window.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          const pop = document.getElementById("agy-hud-popover");
          if (pop && pop.classList.contains("open")) {
            window.__agyHudPopoverOpen = false;
            pop.classList.remove("open");
          }
          return;
        }
        if (e.altKey && e.shiftKey && (e.code === "KeyT" || e.key === "T" || e.key === "t")) {
          e.preventDefault();
          if (typeof window.__agyToggleQuickPopover === "function") {
            window.__agyToggleQuickPopover();
          } else {
            dispatchAction({ type: "open-studio", ts: Date.now() });
          }
        }
      });
    }

    return { ok: true, hudSig: cfg.hudSig };
  })()`;
}

export function buildFullCleanupExpression() {
  return `(() => {
    if (typeof window.__agyCleanupHudObservers === "function") {
      try { window.__agyCleanupHudObservers(); } catch {}
      window.__agyCleanupHudObservers = null;
    }
    if (window.__agyNativeYieldObserver) {
      try { window.__agyNativeYieldObserver.disconnect(); } catch {}
      window.__agyNativeYieldObserver = null;
    }
    for (const id of [
      "antigravity-pro-skin-v1",
      "antigravity-theme-preload",
      "antigravity-theme-studio-v2",
      "agy-theme-studio-hud",
      "agy-theme-studio-hud-style"
    ]) {
      const el = document.getElementById(id);
      if (el) el.remove();
    }
    return { ok: true };
  })()`;
}
