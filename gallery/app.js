/**
 * Antigravity Theme Studio — Modular Frontend Application Controller
 */
(function () {
  const { tr } = globalThis.AgyI18n;
  const { convertVsCodeTheme } = globalThis.AgyVsCodeTheme;

  let builtinThemes = Array.isArray(globalThis.AGY_BUILTIN_THEMES) ? globalThis.AGY_BUILTIN_THEMES : [];
  let customThemes = [];
  let currentFilter = "all";
  let searchQuery = "";
  let uiLang = (() => {
    const qLang = new URLSearchParams(location.search).get("lang");
    if (qLang === "en" || qLang === "zh") return qLang;
    const saved = localStorage.getItem("agy_ui_lang");
    if (saved === "en" || saved === "zh") return saved;
    return (navigator.language || "").toLowerCase().startsWith("zh") ? "zh" : "en";
  })();

  let currentTheme = builtinThemes[0] || {
    id: "terracotta-charcoal",
    name: "Terracotta Charcoal",
    zhName: "赤陶暖炭",
    mode: "dark",
    category: "studio-original",
    license: "MIT",
    description: "",
    enDescription: "",
    native: { preset: "Onyx", background: "#1F1E1D", foreground: "#ECEAE4", accent: "#D97757" },
    enhanced: { sidebarBg: "#181716", cardBg: "#272523", codeBg: "#161514", radius: "12px", glass: false }
  };

  let enhancedEnabled = true;
  let wallpaperId = "none";
  let wallpaperOpacity = 0.14;
  let wallpaperBlur = 0;
  let customPreviewUrl = "";
  let latestUpdateInfo = null;
  let hudShowQuick = true;
  let hudAutoUpdate = true;
  let launchMode = "auto";
  let stockTakenOver = false;
  let lastConnData = null;

  function t(key, vars) {
    return tr(uiLang, key, vars);
  }

  function isOnlineStaticMode() {
    return !location.protocol.startsWith("http") || location.hostname.endsWith("github.io");
  }

  function getAllThemes() {
    return [...customThemes, ...builtinThemes];
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(window.__toastTimer);
    window.__toastTimer = setTimeout(() => el.classList.remove("show"), 3000);
  }

  async function copyText(text, label) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    showToast(t("toastCopied", { label }));
  }

  function hexToRgb(hex) {
    const h = hex.replace("#", "");
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  function rgbToHex([r, g, b]) {
    return "#" + [r, g, b].map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, "0")).join("").toUpperCase();
  }
  function mixRgb(a, b, ratio) {
    return [a[0] + (b[0] - a[0]) * ratio, a[1] + (b[1] - a[1]) * ratio, a[2] + (b[2] - a[2]) * ratio];
  }
  function relLum([r, g, b]) {
    const f = (v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  }
  function calcContrast(hex1, hex2) {
    const l1 = relLum(hexToRgb(hex1));
    const l2 = relLum(hexToRgb(hex2));
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  function buildClientThemeObject({ id, name, zhName, background, foreground, accent, syntax, category = "user-custom", glass = false }) {
    const hex6 = /^#[0-9A-Fa-f]{6}$/;
    if (!hex6.test(background || "") || !hex6.test(foreground || "") || !hex6.test(accent || "")) {
      throw new Error("Invalid 6-digit hex color");
    }
    const bgRgb = hexToRgb(background);
    const fgRgb = hexToRgb(foreground);
    const isDark = relLum(bgRgb) < 0.179;
    const obj = {
      id: id || "custom-" + Date.now().toString(36),
      name: name || zhName || "Custom Theme",
      zhName: zhName || name || "自定义主题",
      mode: isDark ? "dark" : "light",
      category,
      license: category === "vscode-import" ? "VS Code Import" : "User Custom",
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
        sidebarBg: rgbToHex(isDark ? mixRgb(bgRgb, [0, 0, 0], 0.22) : mixRgb(bgRgb, fgRgb, 0.045)),
        cardBg: rgbToHex(isDark ? mixRgb(bgRgb, fgRgb, 0.055) : mixRgb(bgRgb, [255, 255, 255], 0.65)),
        borderColor: isDark ? "rgba(255,255,255,0.10)" : "rgba(0,0,0,0.10)",
        codeBg: rgbToHex(isDark ? mixRgb(bgRgb, [0, 0, 0], 0.28) : mixRgb(bgRgb, fgRgb, 0.06)),
        radius: "12px",
        glass: Boolean(glass)
      }
    };
    if (syntax) obj.syntax = syntax;
    return obj;
  }

  function encodeShareCodeClient(theme) {
    const compact = {
      v: 1,
      n: theme.name,
      z: theme.zhName,
      b: theme.native.background,
      f: theme.native.foreground,
      a: theme.native.accent,
      g: Boolean(theme.enhanced?.glass),
      r: "12px"
    };
    if (theme.syntax) compact.s = theme.syntax;
    const json = JSON.stringify(compact);
    const bytes = new TextEncoder().encode(json);
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    const b64 = btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    return "agy-theme://v1/" + b64;
  }

  function decodeShareCodeClient(code) {
    const trimmed = code.trim();
    const prefix = "agy-theme://v1/";
    if (!trimmed.startsWith(prefix)) throw new Error("agy-theme://v1/ prefix required");
    let b64 = trimmed.slice(prefix.length).replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const data = JSON.parse(new TextDecoder().decode(bytes));
    return buildClientThemeObject({
      name: data.n,
      zhName: data.z,
      background: data.b,
      foreground: data.f,
      accent: data.a,
      syntax: data.s,
      glass: data.g
    });
  }

  function getProceduralPreviewUrl(wpId, accent, fg) {
    const enc = (s) => `data:image/svg+xml;utf8,${encodeURIComponent(s)}`;
    if (wpId === "aurora-mesh") {
      return enc(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 800"><defs><radialGradient id="a" cx="20%" cy="18%" r="55%"><stop offset="0%" stop-color="${accent}" stop-opacity="0.7"/><stop offset="100%" stop-color="${accent}" stop-opacity="0"/></radialGradient><radialGradient id="b" cx="82%" cy="22%" r="50%"><stop offset="0%" stop-color="#6366f1" stop-opacity="0.5"/><stop offset="100%" stop-color="#6366f1" stop-opacity="0"/></radialGradient></defs><rect width="1200" height="800" fill="url(#a)"/><rect width="1200" height="800" fill="url(#b)"/></svg>`);
    }
    if (wpId === "topo-lines") {
      return enc(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400" viewBox="0 0 600 400"><g fill="none" stroke="${accent}" stroke-opacity="0.35" stroke-width="1.3"><path d="M-50 80 C 120 20, 260 150, 650 60"/><path d="M-50 150 C 150 70, 300 210, 650 130"/><path d="M-50 230 C 180 140, 320 290, 650 210"/><ellipse cx="440" cy="140" rx="110" ry="52"/></g></svg>`);
    }
    if (wpId === "dot-matrix") {
      return enc(`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><circle cx="12" cy="12" r="1.4" fill="${fg}" fill-opacity="0.32"/></svg>`);
    }
    if (wpId === "cyber-grid") {
      return enc(`<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40"><path d="M 40 0 L 0 0 0 40" fill="none" stroke="${accent}" stroke-opacity="0.32" stroke-width="1"/></svg>`);
    }
    if (wpId === "zen-waves") {
      return enc(`<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40" viewBox="0 0 80 40"><g fill="none" stroke="${accent}" stroke-opacity="0.3" stroke-width="1.2"><path d="M 0 40 A 40 40 0 0 1 80 40"/><path d="M 14 40 A 26 26 0 0 1 66 40"/><path d="M 28 40 A 12 12 0 0 1 52 40"/></g></svg>`);
    }
    return "";
  }

  function syncHudToggleLabels() {
    const qEl = document.getElementById("hudQuickToggle");
    const nEl = document.getElementById("hudNoticeToggle");
    const mEl = document.getElementById("launchModeToggle");
    const tkEl = document.getElementById("takeoverShortcutBtn");
    if (qEl) {
      qEl.classList.toggle("active", hudShowQuick);
      qEl.textContent = t("hudQuickState", { state: hudShowQuick ? t("stateOn") : t("stateOff") });
    }
    if (nEl) {
      nEl.classList.toggle("active", hudAutoUpdate);
      nEl.textContent = t("hudNoticeState", { state: hudAutoUpdate ? t("stateOn") : t("stateOff") });
    }
    if (mEl) {
      const showModeBtn = Boolean(lastConnData && lastConnData.hansInstalled);
      mEl.style.display = showModeBtn ? "" : "none";
      mEl.classList.toggle("active", launchMode === "stock");
      mEl.textContent = launchMode === "stock" ? t("launchModeStock") : t("launchModeAuto");
    }
    if (tkEl) {
      const hideOnMac = Boolean(lastConnData && lastConnData.platform === "darwin");
      tkEl.style.display = hideOnMac ? "none" : "";
      tkEl.classList.toggle("active", stockTakenOver);
      tkEl.textContent = stockTakenOver ? t("takeoverBtnActive") : t("takeoverBtnIdle");
    }
  }

  function renderConnectionBanner() {
    const badge = document.getElementById("connStatus");
    const banner = document.getElementById("cdpAlertBanner");
    if (isOnlineStaticMode()) {
      badge.textContent = t("connStatic");
      badge.style.color = "";
      banner.classList.remove("visible");
      return;
    }
    if (!lastConnData) {
      badge.textContent = t("connOffline");
      badge.style.color = "";
      banner.classList.remove("visible");
      return;
    }
    if (lastConnData.connected) {
      badge.textContent = t("connConnected", { platform: lastConnData.platform, port: lastConnData.port });
      badge.style.color = "#4ade80";
      banner.classList.remove("visible");
    } else {
      const plain = Boolean(lastConnData.runningWithoutCdp);
      badge.textContent = plain ? t("connWaitingPlain") : t("connWaitingClosed");
      badge.style.color = "#facc15";
      document.getElementById("cdpAlertTitle").textContent = plain ? t("cdpPlainTitle") : t("cdpClosedTitle");
      document.getElementById("cdpAlertDesc").textContent = plain ? t("cdpPlainDesc") : t("cdpClosedDesc");
      banner.classList.add("visible");
    }
  }

  function applyI18nStaticLabels() {
    document.title = t("pageTitle");
    document.documentElement.lang = uiLang === "en" ? "en" : "zh-CN";
    document.getElementById("langToggleBtn").textContent = t("langSwitch");
    document.getElementById("brandSubtitle").textContent = t("brandSubtitle");
    document.getElementById("searchInput").placeholder = t("searchPlaceholder");
    document.getElementById("enhanceToggle").textContent = t("enhanceBtn");
    document.getElementById("liveResetBtn").textContent = t("resetBtn");

    if (!latestUpdateInfo) {
      document.getElementById("updateBtn").textContent = t("updateCheckBtn");
    } else if (latestUpdateInfo.hasUpdate) {
      document.getElementById("updateBtn").textContent = t("updateAvailableBtn", { ver: latestUpdateInfo.latestVersion });
    } else if (latestUpdateInfo.ok) {
      document.getElementById("updateBtn").textContent = t("updateLatest", { ver: latestUpdateInfo.currentVersion });
    }

    document.getElementById("launchThemedBtn").textContent = t("launchThemedBtn");
    document.getElementById("recheckConnBtn").textContent = t("recheckConnBtn");

    document.getElementById("mockNavNew").textContent = t("mockNavNew");
    document.getElementById("mockNavAuto").textContent = t("mockNavAuto");
    document.getElementById("mockNavCustom").textContent = t("mockNavCustom");
    document.getElementById("mockNavStudio").textContent = t("mockNavStudio");
    document.getElementById("mockNavSub").textContent = t("mockNavSub");
    document.getElementById("mockUserMsg").textContent = t("mockUserMsg");
    document.getElementById("mockInputPlaceholder").textContent = t("mockInputPlaceholder");
    document.getElementById("mockSendBtn").textContent = t("mockSend");

    document.getElementById("persistBannerTitle").textContent = t("persistTitle");
    document.getElementById("persistBannerDesc").textContent = t("persistDesc");
    document.getElementById("previewNoticeBtn").textContent = t("previewNoticeBtn");
    document.getElementById("createLauncherBtn").textContent = t("createLauncherBtn");
    syncHudToggleLabels();

    document.getElementById("panel1Title").textContent = t("panel1Title");
    const wpLabels = {
      none: t("wpNone"),
      "aurora-mesh": t("wpAurora"),
      "topo-lines": t("wpTopo"),
      "dot-matrix": t("wpDots"),
      "cyber-grid": t("wpGrid"),
      "zen-waves": t("wpWaves"),
      custom: t("wpCustom")
    };
    document.querySelectorAll("#wpChips .wp-chip").forEach((c) => {
      const k = c.dataset.wp;
      if (wpLabels[k]) c.textContent = wpLabels[k];
    });
    document.getElementById("lblOpacity").textContent = t("labelOpacity");
    document.getElementById("lblBlur").textContent = t("labelBlur");
    document.getElementById("liveApplyBtn").textContent = t("liveApplyBtn");
    document.getElementById("shareCurrentBtn").textContent = t("shareCurrentBtn");

    document.getElementById("panel2Title").textContent = t("panel2Title");
    document.getElementById("pickBgLabel").textContent = t("pickBgLabel");
    document.getElementById("pickFgLabel").textContent = t("pickFgLabel");
    document.getElementById("pickAccentLabel").textContent = t("pickAccentLabel");
    document.getElementById("customNameInput").placeholder = t("customNamePlaceholder");
    document.getElementById("randomPaletteBtn").textContent = t("randomBtn");
    document.getElementById("saveCustomBtn").textContent = t("saveCustomBtn");
    document.getElementById("importCodeInput").placeholder = t("importCodePlaceholder");
    document.getElementById("importCodeBtn").textContent = t("importCodeBtn");
    document.getElementById("importVscodeFileBtn").textContent = t("importVscodeFileBtn");
    document.getElementById("toggleVscodePasteBtn").textContent = t("toggleVscodePasteBtn");
    document.getElementById("vscodeJsonTextarea").placeholder = t("vscodePastePlaceholder");
    document.getElementById("confirmVscodePasteBtn").textContent = t("confirmVscodePasteBtn");

    document.getElementById("panel3Title").textContent = t("panel3Title");
    const schedEl = document.getElementById("scheduleStatusBadge");
    if (!schedEl.classList.contains("good")) {
      schedEl.textContent = t("schedOff");
    }
    document.getElementById("dayLabel").textContent = t("dayLabel");
    document.getElementById("nightLabel").textContent = t("nightLabel");
    document.getElementById("enableScheduleBtn").textContent = t("enableSchedBtn");
    document.getElementById("disableScheduleBtn").textContent = t("disableSchedBtn");

    document.getElementById("panel4Title").textContent = t("panel4Title");
    document.getElementById("copyAllBtn").textContent = t("copyAllBtn");
    document.getElementById("presetLabel").textContent = t("presetLabel");
    document.getElementById("triColorLabel").textContent = t("triColorLabel");
    document.querySelectorAll(".copy-btn[data-copy]").forEach((b) => {
      b.textContent = t("copyShort");
    });

    const all = getAllThemes();
    const isCustomCat = (x) => x.category === "user-custom" || x.category === "vscode-import";
    const communityCount = all.filter((x) => x.category === "community").length;
    const counts = {
      all: all.length,
      dark: all.filter((x) => x.mode === "dark").length,
      light: all.filter((x) => x.mode === "light").length,
      "user-custom": all.filter(isCustomCat).length,
      "studio-original": all.filter((x) => x.category === "studio-original").length,
      "open-source": all.filter((x) => x.category === "open-source").length,
      community: communityCount
    };
    const filterNames = {
      all: t("filterAll"),
      dark: t("filterDark"),
      light: t("filterLight"),
      "user-custom": t("filterCustom"),
      "studio-original": t("filterOriginal"),
      "open-source": t("filterOpenSource"),
      community: t("filterCommunity")
    };
    document.querySelectorAll("#filters .filter-btn").forEach((b) => {
      const k = b.dataset.filter;
      if (k === "community") {
        b.style.display = communityCount > 0 ? "" : "none";
      }
      b.textContent = `${filterNames[k]} (${counts[k] ?? 0})`;
    });

    updateContrastBadge(document.getElementById("pickBg").value, document.getElementById("pickFg").value);
    renderConnectionBanner();
  }

  function populateScheduleSelects(dayId, nightId) {
    const all = getAllThemes();
    const daySel = document.getElementById("dayThemeSelect");
    const nightSel = document.getElementById("nightThemeSelect");
    const prevDay = dayId || daySel.value;
    const prevNight = nightId || nightSel.value;
    daySel.textContent = "";
    nightSel.textContent = "";
    for (const item of all) {
      const prefix = item.mode === "light" ? "☀️ " : "🌙 ";
      const label = prefix + (uiLang === "en" ? item.name : `${item.zhName} (${item.name})`);
      daySel.appendChild(new Option(label, item.id));
      nightSel.appendChild(new Option(label, item.id));
    }
    daySel.value = all.some((x) => x.id === prevDay) ? prevDay : "editorial-parchment";
    nightSel.value = all.some((x) => x.id === prevNight) ? prevNight : "terracotta-charcoal";
  }

  function updateContrastBadge(bg, fg) {
    const ratio = calcContrast(bg, fg);
    const el = document.getElementById("contrastBadge");
    const level = ratio >= 7 ? t("contrastAAA") : ratio >= 4.5 ? t("contrastAA") : t("contrastLow");
    el.textContent = t("contrastFmt", { ratio: ratio.toFixed(1), level });
    el.className = "badge " + (ratio >= 4.5 ? "good" : "warn");
  }

  function syncPickersFromTheme(theme) {
    document.getElementById("pickBg").value = theme.native.background;
    document.getElementById("pickFg").value = theme.native.foreground;
    document.getElementById("pickAccent").value = theme.native.accent;
    updateContrastBadge(theme.native.background, theme.native.foreground);
  }

  function renderList() {
    applyI18nStaticLabels();
    const listEl = document.getElementById("themeList");
    listEl.textContent = "";
    const q = searchQuery.trim().toLowerCase();
    const filtered = getAllThemes().filter((item) => {
      const catMatch =
        currentFilter === "all" ||
        (currentFilter === "dark" && item.mode === "dark") ||
        (currentFilter === "light" && item.mode === "light") ||
        (currentFilter === "user-custom" && (item.category === "user-custom" || item.category === "vscode-import")) ||
        item.category === currentFilter;
      if (!catMatch) return false;
      if (!q) return true;
      const hay = `${item.name} ${item.zhName} ${item.description || ""} ${item.enDescription || ""} ${item.license || ""} ${item.native.background} ${item.native.accent}`.toLowerCase();
      return hay.includes(q);
    });

    if (filtered.length === 0) {
      const empty = document.createElement("div");
      empty.style.cssText = "padding:24px 12px;text-align:center;color:var(--page-muted);font-size:12.5px;";
      empty.textContent = t("emptySearch");
      listEl.appendChild(empty);
      return;
    }

    const en = uiLang === "en";
    for (const item of filtered) {
      const card = document.createElement("div");
      card.className = "theme-card" + (item.id === currentTheme.id ? " active" : "");
      const isCustom = item.category === "user-custom" || item.category === "vscode-import";
      const primaryTitle = en ? item.name : item.zhName;
      const secondaryTitle = en ? item.zhName : `${item.name} · ${item.license}`;
      const descText = en && item.enDescription ? item.enDescription : item.description;

      const topRow = document.createElement("div");
      topRow.className = "card-top";
      const titleBox = document.createElement("div");
      const titleDiv = document.createElement("div");
      titleDiv.className = "card-title";
      titleDiv.textContent = primaryTitle;
      const subDiv = document.createElement("div");
      subDiv.className = "card-sub";
      subDiv.textContent = secondaryTitle;
      titleBox.appendChild(titleDiv);
      titleBox.appendChild(subDiv);

      const modeBadge = document.createElement("span");
      modeBadge.className = "badge";
      modeBadge.textContent = item.mode === "dark" ? t("badgeDark") : t("badgeLight");
      topRow.appendChild(titleBox);
      topRow.appendChild(modeBadge);

      const swatchRow = document.createElement("div");
      swatchRow.className = "swatches";
      const swGroup = document.createElement("div");
      swGroup.className = "swatch-group";
      for (const hex of [item.native.background, item.enhanced.cardBg, item.native.accent]) {
        const s = document.createElement("span");
        s.className = "swatch";
        s.style.background = hex;
        swGroup.appendChild(s);
      }
      swatchRow.appendChild(swGroup);

      if (isCustom) {
        const delBtn = document.createElement("button");
        delBtn.className = "del-custom-btn";
        delBtn.textContent = t("deleteBtn");
        delBtn.addEventListener("click", async (ev) => {
          ev.stopPropagation();
          if (isOnlineStaticMode()) {
            customThemes = customThemes.filter((x) => x.id !== item.id);
            localStorage.setItem("agy_studio_custom", JSON.stringify(customThemes));
          } else {
            const res = await fetch("/api/delete-custom-theme", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ themeId: item.id })
            });
            const data = await res.json();
            if (data.ok) customThemes = data.customThemes;
          }
          if (currentTheme.id === item.id) currentTheme = getAllThemes()[0];
          populateScheduleSelects();
          renderList();
          renderPreview();
          showToast(t("toastDeleted"));
        });
        swatchRow.appendChild(delBtn);
      }

      const descDiv = document.createElement("div");
      descDiv.className = "card-desc";
      descDiv.textContent = descText || "";

      card.appendChild(topRow);
      card.appendChild(swatchRow);
      card.appendChild(descDiv);

      card.addEventListener("click", () => {
        currentTheme = item;
        syncPickersFromTheme(item);
        renderList();
        renderPreview();
        if (!isOnlineStaticMode() && lastConnData && lastConnData.connected) {
          applyToClient();
        }
      });

      listEl.appendChild(card);
    }
  }

  function renderPreview() {
    const item = currentTheme;
    const mock = document.getElementById("mockWindow");
    const bg = item.native.background;
    const fg = item.native.foreground;
    const accent = item.native.accent;

    mock.style.setProperty("--m-bg", bg);
    mock.style.setProperty("--m-fg", fg);
    mock.style.setProperty("--m-accent", accent);
    mock.style.setProperty("--m-sidebar", enhancedEnabled ? item.enhanced.sidebarBg : bg);
    mock.style.setProperty("--m-card", enhancedEnabled ? item.enhanced.cardBg : bg);
    mock.style.setProperty("--m-code", enhancedEnabled ? item.enhanced.codeBg : bg);
    mock.style.setProperty("--m-border", enhancedEnabled ? item.enhanced.borderColor : "rgba(128,128,128,0.16)");
    mock.style.setProperty("--m-radius", enhancedEnabled ? item.enhanced.radius : "8px");

    const syn = item.syntax || {};
    mock.style.setProperty("--m-syn-kw", syn.keyword || accent);
    mock.style.setProperty("--m-syn-str", syn.string || (item.mode === "dark" ? "#8bd5a0" : "#1e6f43"));
    mock.style.setProperty("--m-syn-fn", syn.function || (item.mode === "dark" ? "#8aadf4" : "#1d4ed8"));
    mock.style.setProperty("--m-syn-cm", syn.comment || fg);

    const wpEl = document.getElementById("mockWpLayer");
    let wpUrl = "";
    if (wallpaperId === "custom" && customPreviewUrl) {
      wpUrl = customPreviewUrl;
      wpEl.style.backgroundSize = "cover";
      wpEl.style.backgroundRepeat = "no-repeat";
    } else if (wallpaperId !== "none") {
      wpUrl = getProceduralPreviewUrl(wallpaperId, accent, fg);
      if (wallpaperId === "dot-matrix") {
        wpEl.style.backgroundSize = "24px 24px";
        wpEl.style.backgroundRepeat = "repeat";
      } else if (wallpaperId === "cyber-grid") {
        wpEl.style.backgroundSize = "40px 40px";
        wpEl.style.backgroundRepeat = "repeat";
      } else if (wallpaperId === "zen-waves") {
        wpEl.style.backgroundSize = "80px 40px";
        wpEl.style.backgroundRepeat = "repeat";
      } else if (wallpaperId === "topo-lines") {
        wpEl.style.backgroundSize = "600px 400px";
        wpEl.style.backgroundRepeat = "repeat";
      } else {
        wpEl.style.backgroundSize = "cover";
        wpEl.style.backgroundRepeat = "no-repeat";
      }
    }
    wpEl.style.backgroundImage = wpUrl ? `url("${wpUrl}")` : "none";
    wpEl.style.opacity = wpUrl ? String(wallpaperOpacity) : "0";
    wpEl.style.filter = wallpaperBlur > 0 ? `blur(${wallpaperBlur}px)` : "none";

    const en = uiLang === "en";
    document.getElementById("mockTitle").textContent = en
      ? `Antigravity — ${item.name}`
      : `Antigravity — ${item.zhName} (${item.name})`;
    document.getElementById("mockBadge").textContent = en
      ? `✦ ${item.name} · ${item.license}`
      : `✦ ${item.zhName} · ${item.license}`;
    document.getElementById("mockDesc").textContent = en && item.enDescription ? item.enDescription : item.description;
    document.getElementById("modeBadge").textContent = item.mode === "dark" ? t("modeDarkFull") : t("modeLightFull");

    document.getElementById("valPreset").textContent = item.native.preset;
    document.getElementById("valBg").textContent = bg;
    document.getElementById("valFg").textContent = fg;
    document.getElementById("valAccent").textContent = accent;
    document.getElementById("dotBg").style.background = bg;
    document.getElementById("dotFg").style.background = fg;
    document.getElementById("dotAccent").style.background = accent;

    const codeEl = document.getElementById("mockCode");
    codeEl.textContent = "";
    const line1 = document.createElement("div");
    const cmSpan = document.createElement("span");
    cmSpan.className = "cm";
    cmSpan.textContent = t("mockCodeComment");
    line1.appendChild(cmSpan);

    const line2 = document.createElement("div");
    const kwSpan = document.createElement("span");
    kwSpan.className = "kw";
    kwSpan.textContent = "const ";
    const fnSpan = document.createElement("span");
    fnSpan.className = "fn";
    fnSpan.textContent = "applySkin";
    const midText = document.createTextNode(" = () => ");
    const strSpan = document.createElement("span");
    strSpan.className = "str";
    strSpan.textContent = `"${encodeShareCodeClient(item).slice(0, 38)}..."`;
    line2.append(kwSpan, fnSpan, midText, strSpan);
    codeEl.append(line1, line2);

    document.querySelectorAll("#wpChips .wp-chip").forEach((c) => {
      c.classList.toggle("active", c.dataset.wp === wallpaperId);
    });
  }

  async function applyToClient() {
    if (isOnlineStaticMode()) {
      showToast(t("toastStaticApply"));
      return;
    }
    try {
      const res = await fetch("/api/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          themeId: currentTheme.id,
          enhanced: enhancedEnabled,
          autoPersist: true,
          wallpaperId,
          wallpaperOpacity,
          wallpaperBlur
        })
      });
      const data = await res.json();
      if (!data.ok) {
        showToast(data.error);
      } else if (data.savedOnly) {
        lastConnData = { ...(lastConnData || {}), connected: false, runningWithoutCdp: Boolean(data.runningWithoutCdp) };
        renderConnectionBanner();
        showToast(data.runningWithoutCdp ? t("toastSavedPlainRunning") : t("toastSavedNotRunning"));
      } else {
        document.getElementById("scheduleStatusBadge").textContent = t("schedManual");
        const disp = uiLang === "en" ? (data.enThemeName || data.themeName) : data.themeName;
        showToast(t("toastAppliedLive", { name: disp }));
      }
    } catch {
      showToast(t("toastConnError"));
    }
  }

  async function refreshConnectionStatus() {
    if (isOnlineStaticMode()) {
      renderConnectionBanner();
      return;
    }
    try {
      const res = await fetch("/api/status");
      const data = await res.json();
      lastConnData = data;
      if (data.version) {
        document.getElementById("verTag").textContent = `v${data.version}`;
      }
      if (Array.isArray(data.builtinThemes) && data.builtinThemes.length > 0) {
        builtinThemes = data.builtinThemes;
      }
      customThemes = data.customThemes || [];
      renderConnectionBanner();
      return data;
    } catch {
      lastConnData = null;
      renderConnectionBanner();
      return null;
    }
  }

  async function initStudioState() {
    if (isOnlineStaticMode()) {
      try {
        customThemes = JSON.parse(localStorage.getItem("agy_studio_custom") || "[]");
      } catch {}
      currentTheme = getAllThemes()[0] || currentTheme;
      const params = new URLSearchParams(location.search);
      const qTheme = params.get("theme");
      if (qTheme) {
        const found = getAllThemes().find((x) => x.id === qTheme);
        if (found) currentTheme = found;
      }
      const qWp = params.get("wp");
      if (qWp) wallpaperId = qWp;
      const qOpacity = params.get("opacity");
      if (qOpacity !== null) {
        const parsedOp = Number(qOpacity);
        if (!Number.isNaN(parsedOp) && parsedOp >= 0 && parsedOp <= 1) {
          wallpaperOpacity = parsedOp;
          document.getElementById("opacityRange").value = String(Math.round(wallpaperOpacity * 100));
          document.getElementById("valOpacity").textContent = `${Math.round(wallpaperOpacity * 100)}%`;
        }
      }
      populateScheduleSelects("editorial-parchment", "terracotta-charcoal");
      syncPickersFromTheme(currentTheme);
      renderList();
      renderPreview();
      return;
    }

    const data = await refreshConnectionStatus();
    if (!data) {
      populateScheduleSelects("editorial-parchment", "terracotta-charcoal");
      syncPickersFromTheme(currentTheme);
      renderList();
      renderPreview();
      return;
    }

    checkAppUpdate(true);
    const st = data.state || {};
    hudShowQuick = st.showQuickButton !== false;
    hudAutoUpdate = st.autoCheckUpdate !== false;
    launchMode = st.launchMode === "stock" ? "stock" : "auto";
    stockTakenOver = Boolean(data.stockShortcutTakenOver);
    populateScheduleSelects(st.dayThemeId, st.nightThemeId);
    document.getElementById("dayStartInput").value = st.dayStart || "07:30";
    document.getElementById("nightStartInput").value = st.nightStart || "19:00";
    const schedBadge = document.getElementById("scheduleStatusBadge");
    if (st.scheduleEnabled) {
      schedBadge.textContent = t("schedOnFmt", { day: st.dayStart, night: st.nightStart });
      schedBadge.className = "badge good";
    } else {
      schedBadge.textContent = t("schedOff");
    }

    const targetId = data.effectiveThemeId || st.activeThemeId;
    currentTheme = getAllThemes().find((x) => x.id === targetId) || getAllThemes()[0] || currentTheme;
    enhancedEnabled = st.enhanced !== false;
    document.getElementById("enhanceToggle").classList.toggle("active", enhancedEnabled);
    wallpaperId = st.wallpaperId || "none";
    wallpaperOpacity = Number(st.wallpaperOpacity ?? 0.14);
    wallpaperBlur = Number(st.wallpaperBlur ?? 0);
    document.getElementById("opacityRange").value = String(Math.round(wallpaperOpacity * 100));
    document.getElementById("valOpacity").textContent = `${Math.round(wallpaperOpacity * 100)}%`;
    document.getElementById("blurRange").value = String(wallpaperBlur);
    document.getElementById("valBlur").textContent = `${wallpaperBlur}px`;

    syncPickersFromTheme(currentTheme);
    renderList();
    renderPreview();
  }

  // VS Code 主题导入（文件上传 & JSONC 粘贴共用逻辑）
  async function handleVsCodeImport(rawText, fileName) {
    try {
      if (isOnlineStaticMode()) {
        const obj = convertVsCodeTheme(rawText, fileName);
        customThemes = [obj, ...customThemes.filter((x) => x.id !== obj.id)];
        localStorage.setItem("agy_studio_custom", JSON.stringify(customThemes));
        currentTheme = obj;
        syncPickersFromTheme(obj);
        renderList();
        renderPreview();
        showToast(t("toastVscodeImported", { name: obj.name }));
        return;
      }

      const res = await fetch("/api/import-vscode-theme", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawJson: rawText, fileName })
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || "Import error");
      customThemes = data.customThemes;
      currentTheme = data.theme;
      populateScheduleSelects();
      syncPickersFromTheme(currentTheme);
      renderList();
      renderPreview();
      showToast(t("toastVscodeImported", { name: currentTheme.name }));
      await applyToClient();
    } catch (err) {
      showToast(t("toastImportFailed", { err: err.message }));
    }
  }

  // 事件绑定
  function onPickerLiveChange() {
    const bg = document.getElementById("pickBg").value;
    const fg = document.getElementById("pickFg").value;
    const accent = document.getElementById("pickAccent").value;
    const name = document.getElementById("customNameInput").value.trim() || (uiLang === "en" ? "Live Preview" : "实时调色预览");
    updateContrastBadge(bg, fg);
    currentTheme = buildClientThemeObject({ id: "__preview__", name, zhName: name, background: bg, foreground: fg, accent });
    renderPreview();
  }
  ["pickBg", "pickFg", "pickAccent"].forEach((id) => {
    document.getElementById(id).addEventListener("input", onPickerLiveChange);
  });

  document.getElementById("randomPaletteBtn").addEventListener("click", () => {
    const presets = [
      ["#141820", "#E6EDF3", "#58A6FF", uiLang === "en" ? "Abyss Aurora" : "深海极光"],
      ["#1C1917", "#F5F5F4", "#F59E0B", uiLang === "en" ? "Amber Onyx" : "琥珀黑金"],
      ["#131B18", "#E2ECE7", "#34D399", uiLang === "en" ? "Emerald Woods" : "翡翠森夜"],
      ["#F7F5F0", "#262320", "#9333EA", uiLang === "en" ? "Rice Paper Iris" : "暖宣紫韵"],
      ["#F0F4F8", "#1E293B", "#0EA5E9", uiLang === "en" ? "Glacier Sky" : "冰川晴空"],
      ["#1D1626", "#EDE9FE", "#F472B6", uiLang === "en" ? "Neon Dusk" : "霓虹暮紫"]
    ];
    const pick = presets[Math.floor(Math.random() * presets.length)];
    document.getElementById("pickBg").value = pick[0];
    document.getElementById("pickFg").value = pick[1];
    document.getElementById("pickAccent").value = pick[2];
    document.getElementById("customNameInput").value = pick[3];
    onPickerLiveChange();
  });

  document.getElementById("saveCustomBtn").addEventListener("click", async () => {
    const bg = document.getElementById("pickBg").value;
    const fg = document.getElementById("pickFg").value;
    const accent = document.getElementById("pickAccent").value;
    const zhName = document.getElementById("customNameInput").value.trim() || (uiLang === "en" ? "My Custom Theme" : "我的自定义主题");

    if (isOnlineStaticMode()) {
      const obj = buildClientThemeObject({ name: zhName, zhName, background: bg, foreground: fg, accent });
      customThemes = [obj, ...customThemes];
      localStorage.setItem("agy_studio_custom", JSON.stringify(customThemes));
      currentTheme = obj;
      renderList();
      renderPreview();
      showToast(t("toastSavedLocalBrowser"));
      return;
    }

    const res = await fetch("/api/custom-theme", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: zhName, zhName, background: bg, foreground: fg, accent })
    });
    const data = await res.json();
    if (!data.ok) {
      showToast(t("toastSaveFailed", { err: data.error || "" }));
      return;
    }
    customThemes = data.customThemes;
    currentTheme = data.theme;
    populateScheduleSelects();
    renderList();
    renderPreview();
    await applyToClient();
  });

  document.getElementById("shareCurrentBtn").addEventListener("click", () => {
    const code = encodeShareCodeClient(currentTheme);
    copyText(code, uiLang === "en" ? currentTheme.name : currentTheme.zhName);
  });

  document.getElementById("importCodeBtn").addEventListener("click", async () => {
    const raw = document.getElementById("importCodeInput").value.trim();
    if (!raw) {
      showToast(t("toastPasteShareFirst"));
      return;
    }
    try {
      if (isOnlineStaticMode()) {
        const obj = decodeShareCodeClient(raw);
        customThemes = [obj, ...customThemes];
        localStorage.setItem("agy_studio_custom", JSON.stringify(customThemes));
        currentTheme = obj;
        syncPickersFromTheme(obj);
        renderList();
        renderPreview();
        document.getElementById("importCodeInput").value = "";
        showToast(t("toastImportedTheme", { name: uiLang === "en" ? obj.name : obj.zhName }));
        return;
      }
      const res = await fetch("/api/custom-theme", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shareCode: raw })
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error);
      customThemes = data.customThemes;
      currentTheme = data.theme;
      document.getElementById("importCodeInput").value = "";
      populateScheduleSelects();
      syncPickersFromTheme(currentTheme);
      renderList();
      renderPreview();
      showToast(t("toastImportedTheme", { name: uiLang === "en" ? currentTheme.name : currentTheme.zhName }));
      await applyToClient();
    } catch (e) {
      showToast(t("toastImportFailed", { err: e.message }));
    }
  });

  document.getElementById("importVscodeFileBtn").addEventListener("click", () => {
    document.getElementById("vscodeFileInput").click();
  });

  document.getElementById("vscodeFileInput").addEventListener("change", (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      handleVsCodeImport(String(reader.result || ""), file.name);
      ev.target.value = "";
    };
    reader.readAsText(file);
  });

  document.getElementById("toggleVscodePasteBtn").addEventListener("click", () => {
    document.getElementById("vscodePasteDrawer").classList.toggle("open");
  });

  document.getElementById("confirmVscodePasteBtn").addEventListener("click", () => {
    const raw = document.getElementById("vscodeJsonTextarea").value.trim();
    if (!raw) {
      showToast(t("toastPasteVscodeFirst"));
      return;
    }
    handleVsCodeImport(raw, "Pasted VS Code Theme");
    document.getElementById("vscodeJsonTextarea").value = "";
    document.getElementById("vscodePasteDrawer").classList.remove("open");
  });

  document.getElementById("launchThemedBtn").addEventListener("click", async () => {
    if (isOnlineStaticMode()) return;
    showToast(t("toastLaunchingClient"));
    try {
      const res = await fetch("/api/launch-themed", { method: "POST" });
      const data = await res.json();
      if (!data.ok && data.runningWithoutCdp) {
        showToast(t("toastPleaseClosePlainFirst"));
        await refreshConnectionStatus();
        return;
      }
      await refreshConnectionStatus();
      if (data.connected) {
        showToast(t("toastLaunchedConnected", { port: data.port }));
        await applyToClient();
      } else {
        showToast(t("toastLaunchedStarting"));
      }
    } catch {
      showToast(t("toastConnError"));
    }
  });

  document.getElementById("recheckConnBtn").addEventListener("click", async () => {
    const data = await refreshConnectionStatus();
    if (data && data.connected) {
      showToast(t("connConnected", { platform: data.platform, port: data.port }));
    }
  });

  async function updateSchedule(enabled) {
    if (isOnlineStaticMode()) {
      showToast(t("toastLocalNeededSched"));
      return;
    }
    const payload = {
      scheduleEnabled: enabled,
      dayStart: document.getElementById("dayStartInput").value || "07:30",
      nightStart: document.getElementById("nightStartInput").value || "19:00",
      dayThemeId: document.getElementById("dayThemeSelect").value,
      nightThemeId: document.getElementById("nightThemeSelect").value
    };
    const res = await fetch("/api/schedule", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (data.ok) {
      const badge = document.getElementById("scheduleStatusBadge");
      if (enabled) {
        badge.textContent = t("schedOnFmt", { day: payload.dayStart, night: payload.nightStart });
        badge.className = "badge good";
        showToast(t("toastSchedEnabled", { name: data.effectiveThemeName }));
      } else {
        badge.textContent = t("schedOff");
        badge.className = "badge";
        showToast(t("toastSchedDisabled"));
      }
    }
  }
  document.getElementById("enableScheduleBtn").addEventListener("click", () => updateSchedule(true));
  document.getElementById("disableScheduleBtn").addEventListener("click", () => updateSchedule(false));

  document.querySelectorAll("#filters .filter-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#filters .filter-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      currentFilter = btn.dataset.filter;
      renderList();
    });
  });

  document.getElementById("enhanceToggle").addEventListener("click", (e) => {
    enhancedEnabled = !enhancedEnabled;
    e.currentTarget.classList.toggle("active", enhancedEnabled);
    renderPreview();
  });

  document.querySelectorAll("#wpChips .wp-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      const wp = chip.dataset.wp;
      if (wp === "custom") {
        document.getElementById("wpFileInput").click();
        return;
      }
      wallpaperId = wp;
      renderPreview();
    });
  });

  document.getElementById("wpFileInput").addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      showToast(t("toastImgTooLarge"));
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      customPreviewUrl = String(reader.result);
      wallpaperId = "custom";
      renderPreview();
      if (!isOnlineStaticMode()) {
        const res = await fetch("/api/wallpaper", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ dataUrl: customPreviewUrl })
        });
        const data = await res.json();
        if (data.ok) applyToClient();
      }
    };
    reader.readAsDataURL(file);
  });

  document.getElementById("opacityRange").addEventListener("input", (e) => {
    wallpaperOpacity = Number(e.target.value) / 100;
    document.getElementById("valOpacity").textContent = `${e.target.value}%`;
    renderPreview();
  });
  document.getElementById("opacityRange").addEventListener("change", () => {
    if (wallpaperId !== "none") applyToClient();
  });

  document.getElementById("blurRange").addEventListener("input", (e) => {
    wallpaperBlur = Number(e.target.value);
    document.getElementById("valBlur").textContent = `${wallpaperBlur}px`;
    renderPreview();
  });
  document.getElementById("blurRange").addEventListener("change", () => {
    if (wallpaperId !== "none") applyToClient();
  });

  document.getElementById("liveApplyBtn").addEventListener("click", async () => {
    if (currentTheme.id === "__preview__") {
      document.getElementById("saveCustomBtn").click();
      return;
    }
    await applyToClient();
  });

  document.getElementById("liveResetBtn").addEventListener("click", async () => {
    if (isOnlineStaticMode()) return;
    const res = await fetch("/api/reset", { method: "POST" });
    const data = await res.json();
    if (data.ok) showToast(t("toastResetNative"));
  });

  document.getElementById("createLauncherBtn").addEventListener("click", async () => {
    if (isOnlineStaticMode()) {
      showToast(t("toastLocalNeededLauncher"));
      return;
    }
    const res = await fetch("/api/create-launcher", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lang: uiLang, mode: launchMode })
    });
    const data = await res.json();
    if (data.ok) showToast(t("toastLauncherCreated", { path: data.path }));
  });

  document.getElementById("takeoverShortcutBtn").addEventListener("click", async () => {
    if (isOnlineStaticMode()) {
      showToast(t("toastLocalNeededLauncher"));
      return;
    }
    try {
      const action = stockTakenOver ? "restore" : "takeover";
      const res = await fetch("/api/takeover-shortcut", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action })
      });
      const data = await res.json();
      if (!data.ok) {
        showToast(t("toastTakeoverUnsupported", { msg: data.message || data.error || "" }));
        return;
      }
      stockTakenOver = Boolean(data.takenOver);
      syncHudToggleLabels();
      showToast(stockTakenOver ? t("toastTakeoverDone") : t("toastRestoreDone"));
    } catch {
      showToast(t("toastLocalNeededLauncher"));
    }
  });

  document.getElementById("launchModeToggle").addEventListener("click", () => {
    const nextMode = launchMode === "stock" ? "auto" : "stock";
    saveHudSettings({ launchMode: nextMode });
  });

  document.querySelectorAll(".copy-btn[data-copy]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const map = {
        bg: [t("labelBg"), currentTheme.native.background.replace("#", "")],
        fg: [t("labelFg"), currentTheme.native.foreground.replace("#", "")],
        accent: [t("labelAccent"), currentTheme.native.accent.replace("#", "")]
      };
      const [label, val] = map[btn.dataset.copy];
      copyText(val, `${label}: ${val}`);
    });
  });

  document.getElementById("copyAllBtn").addEventListener("click", () => {
    const item = currentTheme;
    const title = uiLang === "en" ? item.name : item.zhName;
    copyText(
      `${title} | Preset:${item.native.preset} | BG:${item.native.background.replace("#", "")} | FG:${item.native.foreground.replace("#", "")} | Accent:${item.native.accent.replace("#", "")}`,
      t("labelFullRecipe")
    );
  });

  async function checkAppUpdate(silent = false) {
    const btn = document.getElementById("updateBtn");
    if (isOnlineStaticMode()) {
      if (!silent) window.open("https://github.com/wangzhancheng9949-ship-it/antigravity-theme-studio/releases/latest", "_blank");
      return;
    }
    if (!silent) btn.textContent = t("updateChecking");
    try {
      const res = await fetch("/api/check-update");
      const data = await res.json();
      latestUpdateInfo = data;
      if (!data.ok) {
        btn.textContent = t("updateCheckBtn");
        if (!silent) showToast(t("toastUpdateCheckFailed", { err: data.error }));
        return;
      }
      if (data.hasUpdate) {
        btn.textContent = t("updateAvailableBtn", { ver: data.latestVersion });
        btn.classList.add("active");
        if (!silent) showToast(t("toastUpdateFound", { ver: data.latestVersion }));
      } else {
        btn.textContent = t("updateLatest", { ver: data.currentVersion });
        btn.classList.remove("active");
        if (!silent) showToast(t("toastAlreadyLatest", { ver: data.currentVersion }));
      }
    } catch {
      btn.textContent = t("updateCheckBtn");
      if (!silent) showToast(t("toastUpdateCheckFailed", { err: "Network" }));
    }
  }

  document.getElementById("updateBtn").addEventListener("click", async () => {
    const btn = document.getElementById("updateBtn");
    if (isOnlineStaticMode()) {
      window.open("https://github.com/wangzhancheng9949-ship-it/antigravity-theme-studio/releases/latest", "_blank");
      return;
    }
    if (latestUpdateInfo && latestUpdateInfo.hasUpdate) {
      btn.textContent = t("updateUpdating");
      btn.disabled = true;
      try {
        const res = await fetch("/api/update", { method: "POST" });
        const data = await res.json();
        if (data.ok && data.updated) {
          showToast(t("toastUpdatedReload", { ver: data.to }));
          setTimeout(() => location.reload(), 2000);
        } else {
          showToast(data.error || t("toastAlreadyLatest", { ver: latestUpdateInfo.currentVersion }));
          btn.disabled = false;
          checkAppUpdate(true);
        }
      } catch {
        showToast(t("toastUpdateInterrupted"));
        btn.disabled = false;
      }
    } else {
      await checkAppUpdate(false);
    }
  });

  async function saveHudSettings(patch) {
    if (isOnlineStaticMode()) {
      showToast(t("toastLocalNeededHud"));
      return;
    }
    try {
      const res = await fetch("/api/hud-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch)
      });
      const data = await res.json();
      if (data.ok) {
        if (data.state) {
          hudShowQuick = data.state.showQuickButton !== false;
          hudAutoUpdate = data.state.autoCheckUpdate !== false;
          launchMode = data.state.launchMode || "auto";
        }
        syncHudToggleLabels();
        showToast(data.connected ? t("toastHudSyncedLive") : t("toastHudSavedPending"));
      }
    } catch {
      showToast(t("toastLocalNeededHud"));
    }
  }

  document.getElementById("hudQuickToggle").addEventListener("click", () => {
    hudShowQuick = !hudShowQuick;
    saveHudSettings({ showQuickButton: hudShowQuick });
  });

  document.getElementById("hudNoticeToggle").addEventListener("click", () => {
    hudAutoUpdate = !hudAutoUpdate;
    saveHudSettings({ autoCheckUpdate: hudAutoUpdate });
  });

  document.getElementById("previewNoticeBtn").addEventListener("click", async () => {
    if (isOnlineStaticMode()) {
      showToast(t("toastLocalNeededHud"));
      return;
    }
    const res = await fetch("/api/preview-notice", { method: "POST" });
    const data = await res.json();
    if (data.ok && data.connected) {
      showToast(t("toastPreviewSent"));
    } else {
      showToast(t("toastPreviewNoClient"));
    }
  });

  document.getElementById("searchInput").addEventListener("input", (e) => {
    searchQuery = e.target.value || "";
    renderList();
  });

  document.getElementById("langToggleBtn").addEventListener("click", () => {
    uiLang = uiLang === "en" ? "zh" : "en";
    localStorage.setItem("agy_ui_lang", uiLang);
    populateScheduleSelects();
    renderList();
    renderPreview();
  });

  initStudioState();
})();
