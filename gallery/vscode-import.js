/**
 * Universal VS Code Color Theme (.json / .jsonc) Importer for Antigravity Theme Studio
 * Runs identically in Browser (<script>) and Node ESM (`import "../gallery/vscode-import.js"`).
 * Features:
 *   - String-safe JSONC stripper (// line comments, block comments, trailing commas, BOM)
 *   - #RGB, #RGBA, #RRGGBB, and #RRGGBBAA alpha-blending normalization
 *   - Workbench colors + TextMate tokenColors + semanticTokenColors extraction
 *   - Automatic WCAG AA (>= 4.5:1) foreground contrast safeguard
 */
(function (root) {
  function stripJsonc(rawText) {
    const src = String(rawText || "").replace(/^\uFEFF/, "");
    let out = "";
    let inString = false;
    let quoteChar = '"';
    let i = 0;

    while (i < src.length) {
      const ch = src[i];
      const next = src[i + 1];

      if (inString) {
        out += ch;
        if (ch === "\\" && i + 1 < src.length) {
          out += src[i + 1];
          i += 2;
          continue;
        }
        if (ch === quoteChar) {
          inString = false;
        }
        i++;
        continue;
      }

      if (ch === '"') {
        inString = true;
        quoteChar = ch;
        out += ch;
        i++;
        continue;
      }

      // Single-line comment
      if (ch === "/" && next === "/") {
        i += 2;
        while (i < src.length && src[i] !== "\n") i++;
        continue;
      }

      // Multi-line comment
      if (ch === "/" && next === "*") {
        i += 2;
        while (i + 1 < src.length && !(src[i] === "*" && src[i + 1] === "/")) i++;
        i += 2;
        continue;
      }

      out += ch;
      i++;
    }

    // Remove trailing commas outside strings
    let cleaned = "";
    inString = false;
    for (let j = 0; j < out.length; j++) {
      const c = out[j];
      if (inString) {
        cleaned += c;
        if (c === "\\" && j + 1 < out.length) {
          cleaned += out[++j];
          continue;
        }
        if (c === '"') inString = false;
        continue;
      }
      if (c === '"') {
        inString = true;
        cleaned += c;
        continue;
      }
      if (c === ",") {
        let k = j + 1;
        while (k < out.length && /\s/.test(out[k])) k++;
        if (out[k] === "}" || out[k] === "]") {
          continue;
        }
      }
      cleaned += c;
    }

    return cleaned;
  }

  function hexToRgb(hex6) {
    const h = hex6.replace("#", "");
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16)
    ];
  }

  function rgbToHex([r, g, b]) {
    return (
      "#" +
      [r, g, b]
        .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0"))
        .join("")
        .toUpperCase()
    );
  }

  function mixRgb(a, b, t) {
    return [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t
    ];
  }

  function relLum([r, g, b]) {
    const f = (v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  }

  function contrastRgb(c1, c2) {
    const l1 = relLum(c1);
    const l2 = relLum(c2);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  function normalizeHexColor(val, backdropRgb = [30, 30, 46]) {
    if (typeof val !== "string") return null;
    const s = val.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(s)) {
      return s.toUpperCase();
    }
    if (/^#[0-9a-fA-F]{3}$/.test(s)) {
      return (
        "#" +
        s[1] + s[1] +
        s[2] + s[2] +
        s[3] + s[3]
      ).toUpperCase();
    }
    if (/^#[0-9a-fA-F]{4}$/.test(s)) {
      const r = parseInt(s[1] + s[1], 16);
      const g = parseInt(s[2] + s[2], 16);
      const b = parseInt(s[3] + s[3], 16);
      const a = parseInt(s[4] + s[4], 16) / 255;
      if (a < 0.12) return null;
      return rgbToHex(mixRgb(backdropRgb, [r, g, b], a));
    }
    if (/^#[0-9a-fA-F]{8}$/.test(s)) {
      const r = parseInt(s.slice(1, 3), 16);
      const g = parseInt(s.slice(3, 5), 16);
      const b = parseInt(s.slice(5, 7), 16);
      const a = parseInt(s.slice(7, 9), 16) / 255;
      if (a < 0.12) return null;
      return rgbToHex(mixRgb(backdropRgb, [r, g, b], a));
    }
    return null;
  }

  function pickFirstColor(colorsObj, keys, backdropRgb) {
    if (!colorsObj || typeof colorsObj !== "object") return null;
    for (const k of keys) {
      const norm = normalizeHexColor(colorsObj[k], backdropRgb);
      if (norm) return norm;
    }
    return null;
  }

  function extractTokenSyntax(data, backdropRgb) {
    const syntax = {};
    const rules = Array.isArray(data.tokenColors)
      ? data.tokenColors
      : Array.isArray(data.settings)
        ? data.settings
        : [];
    const matchers = [
      ["comment", /(^|[.,\s])comment(\b|\.)/i],
      ["keyword", /(^|[.,\s])(keyword|storage\.type|storage\.modifier)(\b|\.)/i],
      ["string", /(^|[.,\s])string(\b|\.)/i],
      ["number", /(^|[.,\s])(constant\.numeric|constant\.language|constant\.character)(\b|\.)/i],
      ["function", /(^|[.,\s])(entity\.name\.function|support\.function)(\b|\.)/i],
      ["type", /(^|[.,\s])(entity\.name\.type|entity\.name\.class|support\.type|support\.class)(\b|\.)/i],
      ["variable", /(^|[.,\s])(variable|identifier)(\b|\.)/i]
    ];

    for (const rule of rules) {
      if (!rule || !rule.settings || !rule.settings.foreground) continue;
      const fg = normalizeHexColor(rule.settings.foreground, backdropRgb);
      if (!fg) continue;
      const scopes = Array.isArray(rule.scope)
        ? rule.scope.join(", ")
        : typeof rule.scope === "string"
          ? rule.scope
          : "";
      if (!scopes) continue;
      for (const [slot, regex] of matchers) {
        if (!syntax[slot] && regex.test(scopes)) {
          syntax[slot] = fg;
        }
      }
    }

    const sem = data.semanticTokenColors;
    if (sem && typeof sem === "object") {
      const semMap = {
        comment: ["comment"],
        keyword: ["keyword"],
        string: ["string"],
        number: ["number", "enumMember"],
        function: ["function", "method"],
        type: ["type", "class", "interface"],
        variable: ["variable", "parameter"]
      };
      for (const [slot, keys] of Object.entries(semMap)) {
        if (syntax[slot]) continue;
        for (const k of keys) {
          const v = sem[k];
          const raw = typeof v === "string" ? v : v && typeof v === "object" ? v.foreground : null;
          const hex = normalizeHexColor(raw, backdropRgb);
          if (hex) {
            syntax[slot] = hex;
            break;
          }
        }
      }
    }

    return syntax;
  }

  function ensureReadableForeground(bgHex, fgHex) {
    const bgRgb = hexToRgb(bgHex);
    const fgRgb = hexToRgb(fgHex);
    if (contrastRgb(bgRgb, fgRgb) >= 4.5) return fgHex;

    // WCAG 2.x exact equal-contrast relative luminance midpoint (~0.1791)
    const preferLightText = relLum(bgRgb) < 0.179;
    const target = preferLightText ? [245, 247, 250] : [20, 22, 28];
    for (let step = 1; step <= 10; step++) {
      const candidate = mixRgb(fgRgb, target, step / 10);
      if (contrastRgb(bgRgb, candidate) >= 4.55) {
        return rgbToHex(candidate);
      }
    }
    return rgbToHex(target);
  }

  function convertVsCodeTheme(rawInput, fallbackTitle = "") {
    let data;
    if (typeof rawInput === "string") {
      try {
        data = JSON.parse(stripJsonc(rawInput));
      } catch (err) {
        throw new Error(`VS Code 主题 JSON 解析失败：${err.message}`);
      }
    } else if (rawInput && typeof rawInput === "object") {
      data = rawInput;
    } else {
      throw new Error("无效的 VS Code 主题内容");
    }

    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new Error("无效的 VS Code 主题结构（根节点必须是 JSON 对象）");
    }

    const colors = data.colors && typeof data.colors === "object" && !Array.isArray(data.colors) ? data.colors : {};
    const rawRules = Array.isArray(data.tokenColors)
      ? data.tokenColors
      : Array.isArray(data.settings)
        ? data.settings
        : [];
    const hasGlobalRule = rawRules.find((r) => r && !r.scope && r.settings && (r.settings.background || r.settings.foreground));
    if (
      Object.keys(colors).length === 0 &&
      rawRules.length === 0 &&
      (!data.semanticTokenColors || Object.keys(data.semanticTokenColors).length === 0)
    ) {
      if (data.include) {
        throw new Error(`该文件仅包含 include 引用 (${data.include})，请导入含完整 colors 的主主题文件`);
      }
      throw new Error("未检测到有效的 VS Code 主题 colors 或 tokenColors 字段");
    }

    const declaredLight = String(data.type || data.uiTheme || "").toLowerCase().includes("light") ||
      String(data.uiTheme || "") === "vs";

    const defaultBgRgb = declaredLight ? [250, 250, 250] : [30, 30, 46];
    const background =
      pickFirstColor(
        colors,
        ["editor.background", "panel.background", "sideBar.background", "window.activeBorder"],
        defaultBgRgb
      ) ||
      (hasGlobalRule ? normalizeHexColor(hasGlobalRule.settings.background, defaultBgRgb) : null) ||
      (declaredLight ? "#FAFAFA" : "#1E1E2E");

    const bgRgb = hexToRgb(background);
    const isDark = relLum(bgRgb) < 0.179;

    const rawForeground =
      pickFirstColor(
        colors,
        ["editor.foreground", "foreground", "sideBar.foreground", "terminal.foreground"],
        bgRgb
      ) ||
      (hasGlobalRule ? normalizeHexColor(hasGlobalRule.settings.foreground, bgRgb) : null) ||
      (isDark ? "#E6EDF3" : "#1F2328");

    const foreground = ensureReadableForeground(background, rawForeground);
    const syntax = extractTokenSyntax(data, bgRgb);

    const accent =
      pickFirstColor(
        colors,
        [
          "button.background",
          "activityBarBadge.background",
          "focusBorder",
          "textLink.foreground",
          "progressBar.background",
          "badge.background",
          "editorCursor.foreground"
        ],
        bgRgb
      ) ||
      syntax.keyword ||
      syntax.function ||
      (isDark ? "#7C6BF0" : "#4F46E5");

    const sidebarBg = pickFirstColor(
      colors,
      ["sideBar.background", "activityBar.background"],
      bgRgb
    );
    const cardBg = pickFirstColor(
      colors,
      ["editorWidget.background", "dropdown.background", "quickInput.background", "input.background"],
      bgRgb
    );
    const codeBg = pickFirstColor(
      colors,
      ["textCodeBlock.background", "terminal.background", "editorPane.background"],
      bgRgb
    );

    const safeFallback = String(fallbackTitle || "");
    const baseName = String(
      data.name ||
      safeFallback.replace(/\.(color-theme\.)?jsonc?$/i, "") ||
      "VS Code Theme"
    )
      .trim()
      .slice(0, 40)
      .replace(/[<>]/g, "");

    const slug = baseName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 28);
    const id = `vscode-${slug || Date.now().toString(36)}`;

    const fgRgb = hexToRgb(foreground);
    const resolvedSidebar = sidebarBg || rgbToHex(isDark ? mixRgb(bgRgb, [0, 0, 0], 0.22) : mixRgb(bgRgb, fgRgb, 0.045));
    const resolvedCard = cardBg || rgbToHex(isDark ? mixRgb(bgRgb, fgRgb, 0.055) : mixRgb(bgRgb, [255, 255, 255], 0.65));
    const resolvedCode = codeBg || rgbToHex(isDark ? mixRgb(bgRgb, [0, 0, 0], 0.28) : mixRgb(bgRgb, fgRgb, 0.06));

    return {
      id,
      name: baseName,
      zhName: `${baseName}`,
      mode: isDark ? "dark" : "light",
      category: "vscode-import",
      license: "VS Code Import",
      description: `导入自 VS Code 主题 (${background} / ${accent})`,
      enDescription: `Imported from VS Code theme (${background} / ${accent})`,
      native: {
        preset: isDark ? "Onyx" : "Everforest Light",
        background,
        foreground,
        accent,
        contrast: "default",
        font: "Google Sans",
        fontSize: 14
      },
      enhanced: {
        sidebarBg: resolvedSidebar,
        cardBg: resolvedCard,
        borderColor: isDark ? "rgba(255,255,255,0.10)" : "rgba(0,0,0,0.10)",
        codeBg: resolvedCode,
        radius: "12px",
        glass: false
      },
      ...(Object.keys(syntax).length > 0 ? { syntax } : {})
    };
  }

  root.AgyVsCodeTheme = {
    stripJsonc,
    normalizeHexColor,
    convertVsCodeTheme
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
