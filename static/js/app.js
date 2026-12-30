/* ==========================================================================
   DELLA & BELLEZE Dual-Brand DTC Executive Decision Center (v4)
   6 Executive Screens + 2 Deep Playbook Tabs | AES-256-GCM Encrypted | PT Aligned
   ========================================================================== */
(function () {
  "use strict";

  const STATIC_CFG = window.__STATIC_PAGES_CONFIG__ || { dataFile: "./data/dashboard_dual_v2.enc.json" };
  const SESSION_KEY = "della_belleze_auth_v2";
  const TARGETS_KEY = "della_belleze_targets_v4";
  const ALERT_STATUS_KEY = "della_belleze_alert_status_v4";
  const FOLLOWUP_KEY = "della_belleze_followups_v4";
  const PROJECTS_KEY = "della_belleze_opt_projects_v3";
  const THEME_KEY = "della_belleze_theme_v2";

  const state = {
    brand: "ALL", // "ALL" | "DELLA" | "BELLEZE"
    preset: "mtd", // "today" | "yesterday" | "last7" | "last14" | "last30" | "mtd" | "lastmonth" | "custom"
    customStart: "2026-12-22",
    customEnd: "2026-12-28",
    activeTab: "overview",
    // Screen 3 (Omnichannel)
    chBrand: "DELLA",
    chView: "shopify", // "shopify" | "align_attribuly" | "platform"
    chWindow: "mtd", // "d29" | "d28" | "7d" | "14d" | "mtd" | "nov"
    expandedCh: {},
    // Screen 4 (Alerts)
    alertCatFilter: "ALL",
    alertPrioFilter: "ALL",
    expandedAlerts: {},
    // Screen 5 (Products)
    prodRankMode: "sales_top20", // sales_top20 | profit_top20 | growth_top20 | decline_top20 | ad_top20 | loss_top20 | high_cvr_low_traffic | high_sales_low_stock | weekly_matrix
    prodStrategyFilter: "ALL",
    prodSearch: "",
    // Screen 6 (Growth)
    growthBrand: "DELLA",
    // Tab 7 (DELLA Selection)
    selSubTab: "video",
    // Tab 8 (Tracker)
    trackerRoleFilter: "ALL",
    trackerStatusFilter: "ALL",
    expandedProjects: {},
    // Persisted stores
    raw: null,
    customTargets: {},
    alertStatuses: {},
    followups: [],
    customProjects: { added: [], overrides: {}, deleted: [] },
    charts: {},
  };

  // ---------- Helpers ----------
  const $ = (id) => document.getElementById(id);
  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const fmtUSD = (v, digits = 0) => {
    if (v === null || v === undefined || Number.isNaN(Number(v))) return "—";
    const num = Number(v);
    const sign = num < 0 ? "-" : "";
    return (
      sign +
      "$" +
      Math.abs(num).toLocaleString("en-US", {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      })
    );
  };
  const fmtSignedUSD = (v, digits = 0) => {
    if (v === null || v === undefined || Number.isNaN(Number(v))) return "—";
    const num = Number(v);
    const sign = num > 0 ? "+" : num < 0 ? "-" : "";
    return (
      sign +
      "$" +
      Math.abs(num).toLocaleString("en-US", {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      })
    );
  };
  const fmtInt = (v) => {
    if (v === null || v === undefined || Number.isNaN(Number(v))) return "—";
    return Math.round(Number(v)).toLocaleString("en-US");
  };
  const fmtPct = (v, digits = 2) => {
    if (v === null || v === undefined || Number.isNaN(Number(v))) return "—";
    return Number(v).toFixed(digits) + "%";
  };
  const fmtX = (v) => {
    if (v === null || v === undefined || Number.isNaN(Number(v))) return "—";
    return Number(v).toFixed(2) + "x";
  };
  const pctDelta = (cur, prev) => {
    if (cur === null || cur === undefined || prev === null || prev === undefined || Number(prev) === 0) return null;
    return ((Number(cur) - Number(prev)) / Math.abs(Number(prev))) * 100;
  };
  const ppDelta = (cur, prev) => {
    if (cur === null || cur === undefined || prev === null || prev === undefined) return null;
    return Number(cur) - Number(prev);
  };

  function cmpSpan(val, { type = "pct", invertGood = false, digits = 1 } = {}) {
    if (val === null || val === undefined || Number.isNaN(Number(val))) {
      return `<strong class="cmp-flat">—</strong>`;
    }
    const n = Number(val);
    const thresh = type === "pp" ? 0.05 : 0.3;
    let cls = "cmp-flat";
    if (Math.abs(n) >= thresh) {
      const good = invertGood ? n < 0 : n > 0;
      cls = good ? "cmp-up" : "cmp-down";
    }
    const sign = n > 0 ? "+" : "";
    const suf = type === "pp" ? "pp" : "%";
    return `<strong class="${cls}">${sign}${n.toFixed(digits)}${suf}</strong>`;
  }

  function deltaBadge(val, { type = "pct", invertGood = false, digits = 1 } = {}) {
    if (val === null || val === undefined || Number.isNaN(Number(val))) {
      return `<span class="delta flat">—</span>`;
    }
    const n = Number(val);
    const thresh = type === "pp" ? 0.05 : 0.3;
    let cls = "flat", dot = "⚪";
    if (Math.abs(n) >= thresh) {
      const good = invertGood ? n < 0 : n > 0;
      cls = good ? "up" : "down";
      dot = good ? "🟢" : "🔴";
    }
    const suffix = type === "pp" ? "pp" : "%";
    const sign = n > 0 ? "+" : "";
    return `<span class="delta ${cls}">${dot} ${sign}${n.toFixed(digits)}${suffix}</span>`;
  }

  function showToast(msg, ms = 3000) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.add("hidden"), ms);
  }

  // ---------- Live PT Clock ----------
  function startPtClock() {
    const update = () => {
      const el = $("ptClock");
      if (!el) return;
      try {
        const now = new Date();
        const fmt = new Intl.DateTimeFormat("zh-CN", {
          timeZone: "America/Los_Angeles",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }).format(now);
        el.textContent = `美西 PT ${fmt}`;
      } catch {
        el.textContent = "美西 PT (America/Los_Angeles)";
      }
    };
    update();
    setInterval(update, 30000);
  }

  // ---------- Theme & ECharts ----------
  function getTheme() {
    return document.documentElement.getAttribute("data-theme") || "light";
  }
  function setTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    try { localStorage.setItem(THEME_KEY, theme); } catch {}
    $("btnThemeToggle").textContent = theme === "dark" ? "浅色" : "深色";
    if (state.raw) renderCurrentTab();
  }
  function palette() {
    const dark = getTheme() === "dark";
    return {
      text: dark ? "#cbd5e1" : "#475569",
      muted: dark ? "#64748b" : "#94a3b8",
      grid: dark ? "#1f2937" : "#e2e8f0",
      cobalt: dark ? "#3b82f6" : "#1d4ed8",
      violet: dark ? "#a78bfa" : "#7c3aed",
      green: dark ? "#10b981" : "#059669",
      amber: dark ? "#f59e0b" : "#d97706",
      red: dark ? "#f87171" : "#dc2626",
      teal: dark ? "#2dd4bf" : "#0d9488",
    };
  }
  function disposeCharts() {
    Object.values(state.charts).forEach((ch) => { try { ch.dispose(); } catch {} });
    state.charts = {};
  }
  function mountChart(id, option) {
    const el = $(id);
    if (!el || typeof echarts === "undefined") return;
    if (state.charts[id]) { try { state.charts[id].dispose(); } catch {} }
    const inst = echarts.init(el);
    inst.setOption(option);
    state.charts[id] = inst;
  }
  window.addEventListener("resize", () => {
    Object.values(state.charts).forEach((ch) => { try { ch.resize(); } catch {} });
  });

  // ---------- WebCrypto AES-256-GCM Decryption ----------
  function b64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  async function decryptPayload(bundle, passphrase) {
    const enc = new TextEncoder();
    const keyMat = await crypto.subtle.importKey("raw", enc.encode(passphrase), { name: "PBKDF2" }, false, ["deriveKey"]);
    const aesKey = await crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: b64ToBytes(bundle.salt), iterations: bundle.iter || 100000, hash: "SHA-256" },
      keyMat,
      { name: "AES-GCM", length: 256 },
      false,
      ["decrypt"]
    );
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64ToBytes(bundle.iv) }, aesKey, b64ToBytes(bundle.ct));
    return JSON.parse(new TextDecoder().decode(plain));
  }

  // ---------- Persistence ----------
  function loadLocalStores() {
    try { state.customTargets = JSON.parse(localStorage.getItem(TARGETS_KEY) || "{}"); } catch { state.customTargets = {}; }
    try { state.alertStatuses = JSON.parse(localStorage.getItem(ALERT_STATUS_KEY) || "{}"); } catch { state.alertStatuses = {}; }
    try { state.followups = JSON.parse(localStorage.getItem(FOLLOWUP_KEY) || "[]"); } catch { state.followups = []; }
    try {
      const p = JSON.parse(localStorage.getItem(PROJECTS_KEY) || "null");
      if (p && typeof p === "object") state.customProjects = p;
    } catch {}
  }
  function saveFollowups() {
    try { localStorage.setItem(FOLLOWUP_KEY, JSON.stringify(state.followups)); } catch {}
  }
  function saveProjectsStore() {
    try { localStorage.setItem(PROJECTS_KEY, JSON.stringify(state.customProjects)); } catch {}
  }
  function getBrandTargets(brand) {
    const def = state.raw.default_targets[brand];
    const cus = state.customTargets[brand] || {};
    return { ...def, ...cus };
  }
  function getCombinedTargets() {
    const dt = getBrandTargets("DELLA");
    const bt = getBrandTargets("BELLEZE");
    const ns = dt.net_sales + bt.net_sales;
    const ad = dt.ad_spend + bt.ad_spend;
    const pr = dt.contrib_profit + bt.contrib_profit;
    const ord = dt.orders + bt.orders;
    return {
      net_sales: ns,
      contrib_profit: pr,
      contrib_margin_pct: ns > 0 ? (pr / ns) * 100 : 0,
      ad_spend: ad,
      ad_ratio_pct: ns > 0 ? (ad / ns) * 100 : 0,
      mer: ad > 0 ? ns / ad : 0,
      orders: ord,
      aov: ord > 0 ? ns / ord : 0,
    };
  }
  function hasCustomTargets() {
    return Object.keys(state.customTargets.DELLA || {}).length > 0 || Object.keys(state.customTargets.BELLEZE || {}).length > 0;
  }

  // ---------- Unified PT Date Engine (8 Presets + 4 Comparisons!) ----------
  function shiftDateStr(dayStr, deltaDays) {
    const dt = new Date(dayStr + "T12:00:00Z");
    dt.setUTCDate(dt.getUTCDate() + deltaDays);
    return dt.toISOString().slice(0, 10);
  }
  function daysBetween(s, e) {
    const a = new Date(s + "T12:00:00Z").getTime();
    const b = new Date(e + "T12:00:00Z").getTime();
    return Math.max(1, Math.round((b - a) / 86400000) + 1);
  }

  function resolveDateRange() {
    const p = state.preset;
    if (p === "today") return { preset: p, label: "今日实时 (2026-12-30 PT 盘中)", start: "2026-12-30", end: "2026-12-30", days: 1, isRealtime: true };
    if (p === "yesterday") return { preset: p, label: "昨日闭日 (2026-12-29 PT)", start: "2026-12-29", end: "2026-12-29", days: 1, isRealtime: false };
    if (p === "last7") return { preset: p, label: "近7天 (12/22–12/28 全源闭日)", start: "2026-12-22", end: "2026-12-28", days: 7, isRealtime: false };
    if (p === "last14") return { preset: p, label: "近14天 (12/15–12/28 全源闭日)", start: "2026-12-15", end: "2026-12-28", days: 14, isRealtime: false };
    if (p === "last30") return { preset: p, label: "近30天 (11/29–12/28 全源闭日)", start: "2026-11-29", end: "2026-12-28", days: 30, isRealtime: false };
    if (p === "lastmonth") return { preset: p, label: "上月全月 (2026-11-01 ~ 11-30)", start: "2026-11-01", end: "2026-11-30", days: 30, isRealtime: false };
    if (p === "custom") {
      const s = state.customStart <= state.customEnd ? state.customStart : state.customEnd;
      const e = state.customStart <= state.customEnd ? state.customEnd : state.customStart;
      return { preset: p, label: `自定义 (${s} ~ ${e})`, start: s, end: e, days: daysBetween(s, e), isRealtime: false };
    }
    // Default: mtd
    return { preset: "mtd", label: "本月累计 (2026-12-01 ~ 12-29)", start: "2026-12-01", end: "2026-12-29", days: 29, isRealtime: false };
  }

  function sumDays(rows, start, end, brand) {
    const sub = rows.filter((r) => r.day >= start && r.day <= end);
    const fullAdDays = sub.filter((r) => r.ad_complete);
    let orders = 0, gross = 0, disc = 0, ret = 0, preRet = 0, net = 0, total = 0;
    let gSp = 0, gHas = false, mSp = 0, mHas = false, bSp = 0, bHas = false;
    let gaSess = 0, gaAtc = 0, gaPur = 0;
    // Closed-ad aligned subset (so MER & ad ratio never artificially skew if 12-29 Google Ads is syncing!)
    let alignedNet = 0, alignedPreRet = 0, alignedAd = 0;

    sub.forEach((r) => {
      orders += r.orders || 0;
      gross += r.gross_sales || 0;
      disc += r.discounts || 0;
      ret += r.returns || 0;
      preRet += r.pre_return_sales || 0;
      net += r.net_sales || 0;
      total += r.total_sales || 0;
      if (r.google_spend !== null && r.google_spend !== undefined) { gSp += r.google_spend; gHas = true; }
      if (r.meta_spend !== null && r.meta_spend !== undefined) { mSp += r.meta_spend; mHas = true; }
      if (r.bing_spend !== null && r.bing_spend !== undefined) { bSp += r.bing_spend; bHas = true; }
      gaSess += r.ga4_sessions || 0;
      gaAtc += r.ga4_atc || 0;
      gaPur += r.ga4_purchases || 0;
      if (r.ad_complete) {
        alignedNet += r.net_sales || 0;
        alignedPreRet += r.pre_return_sales || 0;
        alignedAd += r.ad_spend || 0;
      }
    });

    // Add BELLEZE Dec Pinterest spend ($700) when full Dec MTD window is viewed
    let pinSp = 0;
    if (brand === "BELLEZE" && start <= "2026-12-01" && end >= "2026-12-28") {
      pinSp = state.raw.meta.pinterest_dec_belleze || 0;
      alignedAd += pinSp;
    }

    const partialAd = !gHas && sub.length > 0;
    const totAd = gHas ? alignedAd : (mSp + (brand === "DELLA" ? bSp : 0) + pinSp);
    const effNet = fullAdDays.length > 0 ? alignedNet : net;
    const effPreRet = fullAdDays.length > 0 ? alignedPreRet : preRet;

    const cfg = state.raw.strategy[brand];
    const dp = state.raw.dual_profit[brand];
    // Use SKU-weighted pre-ad margin on exact Dec 29; brand verified pre-ad margin otherwise
    const preAdPct = start === "2026-12-29" && end === "2026-12-29" ? dp.d29_sku_weighted_pre_ad_pct : cfg.pre_ad_margin_pct;
    const breakevenMer = preAdPct > 0 ? 100 / preAdPct : cfg.breakeven_mer;

    const adRatioPct = !partialAd && effNet > 0 ? (totAd / effNet) * 100 : null;
    const merNet = !partialAd && totAd > 0 ? effNet / totAd : null;
    const merPreRet = !partialAd && totAd > 0 ? effPreRet / totAd : null;
    const estProfit = !partialAd ? effNet * (preAdPct / 100) - totAd : null;
    const estMarginPct = !partialAd && effNet > 0 ? (estProfit / effNet) * 100 : null;
    const cvrPct = gaSess > 0 ? (orders / gaSess) * 100 : null;
    const aov = orders > 0 ? net / orders : null;

    return {
      daysCount: sub.length,
      alignedDays: fullAdDays.length,
      partialAd,
      orders,
      gross_sales: gross,
      discounts: disc,
      returns: ret,
      pre_return_sales: preRet,
      net_sales: net,
      total_sales: total,
      google_spend: gHas ? gSp : null,
      meta_spend: mHas ? mSp : null,
      bing_spend: brand === "BELLEZE" && sub.length === 1 ? null : (bHas ? bSp : null),
      bing_tz_diff: brand === "BELLEZE" && sub.length === 1,
      pinterest_spend: pinSp,
      ad_spend: totAd,
      ad_ratio_pct: adRatioPct,
      mer_net: merNet,
      mer_pre_ret: merPreRet,
      pre_ad_margin_pct: preAdPct,
      breakeven_mer: breakevenMer,
      redline_pct: cfg.ad_ratio_redline_pct,
      redline_mer: cfg.redline_mer,
      est_profit: estProfit,
      est_margin_pct: estMarginPct,
      ga4_sessions: gaSess,
      ga4_atc: gaAtc,
      cvr_pct: cvrPct,
      aov,
    };
  }

  function getBrandPeriodBundle(brand, range) {
    const rows = state.raw.daily_90d[brand];
    const yoyRows = state.raw.daily_yoy_dec[brand];
    const t = getBrandTargets(brand);
    const cfg = state.raw.strategy[brand];

    if (range.isRealtime) {
      const rp = state.raw.realtime_pulse.brands[brand];
      const base = state.raw.realtime_pulse.baselines[brand];
      const yest = sumDays(rows, "2026-12-29", "2026-12-29", brand);
      const lastWk = sumDays(rows, "2026-12-23", "2026-12-23", brand);
      const yoyD = sumDays(yoyRows, "2025-12-30", "2025-12-30", brand);
      const preAd = cfg.pre_ad_margin_pct;
      const cur = {
        daysCount: 1, alignedDays: 1, partialAd: false, isRealtime: true,
        orders: rp.orders, gross_sales: rp.gross_sales, discounts: rp.discounts, returns: rp.returns,
        pre_return_sales: rp.pre_return_sales, net_sales: rp.net_sales, total_sales: rp.total_sales,
        google_spend: rp.google_spend, meta_spend: rp.meta_spend,
        bing_spend: rp.bing_spend, bing_tz_diff: brand === "BELLEZE",
        pinterest_spend: rp.pinterest_spend, ad_spend: rp.ad_spend,
        ad_ratio_pct: rp.net_sales > 0 ? (rp.ad_spend / rp.net_sales) * 100 : null,
        mer_net: rp.net_sales > 0 && rp.ad_spend > 0 ? rp.net_sales / rp.ad_spend : null,
        mer_pre_ret: rp.pre_return_sales > 0 && rp.ad_spend > 0 ? rp.pre_return_sales / rp.ad_spend : null,
        pre_ad_margin_pct: preAd, breakeven_mer: cfg.breakeven_mer,
        redline_pct: cfg.ad_ratio_redline_pct, redline_mer: cfg.redline_mer,
        est_profit: rp.net_sales * (preAd / 100) - rp.ad_spend,
        est_margin_pct: rp.net_sales > 0 ? ((rp.net_sales * (preAd / 100) - rp.ad_spend) / rp.net_sales) * 100 : null,
        aov: rp.orders > 0 ? rp.net_sales / rp.orders : null,
      };
      return {
        cur,
        cmp: {
          dod_label: "较14日同时段(0–3点)",
          wow_label: "较上周同日全天",
          yoy_label: "较去年同日全天",
          tgt_label: "较今日日均目标",
          dod_sales: pctDelta(cur.net_sales, base.same_hour_14d_sales),
          wow_sales: pctDelta(cur.net_sales, lastWk.net_sales),
          yoy_sales: pctDelta(cur.net_sales, yoyD.net_sales),
          tgt_sales: pctDelta(cur.net_sales, t.net_sales / 31),
          dod_profit: null, wow_profit: null, yoy_profit: null, tgt_profit: pctDelta(cur.est_profit, t.contrib_profit / 31),
          dod_ad: pctDelta(cur.ad_spend, yest.ad_spend),
          wow_ad: pctDelta(cur.ad_spend, lastWk.ad_spend),
          yoy_ad: pctDelta(cur.ad_spend, yoyD.ad_spend),
          tgt_ad: pctDelta(cur.ad_spend, t.ad_spend / 31),
          dod_mer: null, wow_mer: null, yoy_mer: null, tgt_mer: null,
        },
      };
    }

    const cur = sumDays(rows, range.start, range.end, brand);

    // 4 comparison windows:
    // 1) Prior contiguous period (较昨日/环比)
    let prevStart = shiftDateStr(range.start, -range.days);
    let prevEnd = shiftDateStr(range.end, -range.days);
    if (range.preset === "mtd") {
      prevStart = "2026-11-01";
      prevEnd = "2026-11-29";
    } else if (range.preset === "lastmonth") {
      prevStart = "2026-10-01";
      prevEnd = "2026-10-31";
    }
    const prev = sumDays(rows, prevStart, prevEnd, brand);

    // 2) Same day last week / 7d shifted (较上周同日/周环)
    const wowStart = shiftDateStr(range.start, -7);
    const wowEnd = shiftDateStr(range.end, -7);
    const wow = sumDays(rows, wowStart, wowEnd, brand);

    // 3) YoY (2025-12 exact day-aligned when window overlaps Dec 2026!)
    let yoy = null;
    if (range.start >= "2026-12-01" && range.end <= "2026-12-31") {
      const ys = "2025-" + range.start.slice(5);
      const ye = "2025-" + range.end.slice(5);
      yoy = sumDays(yoyRows, ys, ye, brand);
    }

    // 4) Prorated target for the selected number of days
    const tgtSales = (t.net_sales / 31) * range.days;
    const tgtProfit = (t.contrib_profit / 31) * (cur.alignedDays || range.days);
    const tgtAd = (t.ad_spend / 31) * (cur.alignedDays || range.days);

    return {
      cur,
      prev,
      wow,
      yoy,
      cmp: {
        dod_label: range.days === 1 ? "较前日(12-28)" : range.preset === "mtd" ? "较上月同期" : "较上期环比",
        wow_label: range.days === 1 ? "较上周同日" : "较前7日偏移",
        yoy_label: "较去年同期",
        tgt_label: range.days === 1 ? "较今日目标" : "较同期目标",
        dod_sales: pctDelta(cur.net_sales, prev.net_sales),
        wow_sales: pctDelta(cur.net_sales, wow.net_sales),
        yoy_sales: yoy ? pctDelta(cur.net_sales, yoy.net_sales) : null,
        tgt_sales: pctDelta(cur.net_sales, tgtSales),
        dod_profit: pctDelta(cur.est_profit, prev.est_profit),
        wow_profit: pctDelta(cur.est_profit, wow.est_profit),
        yoy_profit: yoy ? pctDelta(cur.est_profit, yoy.est_profit) : null,
        tgt_profit: pctDelta(cur.est_profit, tgtProfit),
        dod_margin: ppDelta(cur.est_margin_pct, prev.est_margin_pct),
        wow_margin: ppDelta(cur.est_margin_pct, wow.est_margin_pct),
        yoy_margin: yoy ? ppDelta(cur.est_margin_pct, yoy.est_margin_pct) : null,
        tgt_margin: ppDelta(cur.est_margin_pct, t.contrib_margin_pct),
        dod_ad: pctDelta(cur.ad_spend, prev.ad_spend),
        wow_ad: pctDelta(cur.ad_spend, wow.ad_spend),
        yoy_ad: yoy ? pctDelta(cur.ad_spend, yoy.ad_spend) : null,
        tgt_ad: pctDelta(cur.ad_spend, tgtAd),
        dod_mer: pctDelta(cur.mer_net, prev.mer_net),
        wow_mer: pctDelta(cur.mer_net, wow.mer_net),
        yoy_mer: yoy ? pctDelta(cur.mer_net, yoy.mer_net) : null,
        tgt_mer: pctDelta(cur.mer_net, t.mer),
        dod_orders: pctDelta(cur.orders, prev.orders),
        wow_orders: pctDelta(cur.orders, wow.orders),
        yoy_orders: yoy ? pctDelta(cur.orders, yoy.orders) : null,
        tgt_orders: pctDelta(cur.orders, (t.orders / 31) * range.days),
      },
    };
  }

  function combineBundles(db, bb) {
    const dc = db.cur, bc = bb.cur;
    const net = dc.net_sales + bc.net_sales;
    const preRet = dc.pre_return_sales + bc.pre_return_sales;
    const ad = dc.ad_spend + bc.ad_spend;
    const partialAd = dc.partialAd || bc.partialAd;
    const estPr = !partialAd && dc.est_profit !== null && bc.est_profit !== null ? dc.est_profit + bc.est_profit : null;
    const preAdW = net > 0 ? (dc.net_sales * dc.pre_ad_margin_pct + bc.net_sales * bc.pre_ad_margin_pct) / net : 27.4;
    const redlineW = net > 0 ? (dc.net_sales * 17 + bc.net_sales * 21) / net : 17.7;

    // Combined aligned net (for exact MER & Ad Ratio when MTD includes Dec 29 Shopify)
    const dEff = !dc.partialAd && dc.mer_net && dc.ad_spend ? dc.mer_net * dc.ad_spend : dc.net_sales;
    const bEff = !bc.partialAd && bc.mer_net && bc.ad_spend ? bc.mer_net * bc.ad_spend : bc.net_sales;
    const effNet = dEff + bEff;
    const dPreEff = !dc.partialAd && dc.mer_pre_ret && dc.ad_spend ? dc.mer_pre_ret * dc.ad_spend : dc.pre_return_sales;
    const bPreEff = !bc.partialAd && bc.mer_pre_ret && bc.ad_spend ? bc.mer_pre_ret * bc.ad_spend : bc.pre_return_sales;
    const effPreRet = dPreEff + bPreEff;

    const cur = {
      daysCount: dc.daysCount,
      alignedDays: Math.min(dc.alignedDays, bc.alignedDays),
      partialAd,
      isRealtime: dc.isRealtime,
      orders: dc.orders + bc.orders,
      gross_sales: dc.gross_sales + bc.gross_sales,
      discounts: dc.discounts + bc.discounts,
      returns: dc.returns + bc.returns,
      pre_return_sales: preRet,
      net_sales: net,
      total_sales: dc.total_sales + bc.total_sales,
      google_spend: dc.google_spend !== null && bc.google_spend !== null ? dc.google_spend + bc.google_spend : null,
      meta_spend: dc.meta_spend !== null && bc.meta_spend !== null ? dc.meta_spend + bc.meta_spend : null,
      bing_spend: null,
      bing_tz_diff: true,
      pinterest_spend: bc.pinterest_spend || 0,
      ad_spend: ad,
      ad_ratio_pct: !partialAd && effNet > 0 ? (ad / effNet) * 100 : null,
      mer_net: !partialAd && ad > 0 ? effNet / ad : null,
      mer_pre_ret: !partialAd && ad > 0 ? effPreRet / ad : null,
      pre_ad_margin_pct: preAdW,
      breakeven_mer: 100 / preAdW,
      redline_pct: redlineW,
      redline_mer: 100 / redlineW,
      est_profit: estPr,
      est_margin_pct: !partialAd && effNet > 0 && estPr !== null ? (estPr / effNet) * 100 : null,
      ga4_sessions: (dc.ga4_sessions || 0) + (bc.ga4_sessions || 0),
      aov: dc.orders + bc.orders > 0 ? net / (dc.orders + bc.orders) : null,
    };

    const ct = getCombinedTargets();
    const prevNet = (db.prev?.net_sales || 0) + (bb.prev?.net_sales || 0);
    const wowNet = (db.wow?.net_sales || 0) + (bb.wow?.net_sales || 0);
    const yoyNet = db.yoy && bb.yoy ? db.yoy.net_sales + bb.yoy.net_sales : null;
    const prevAd = (db.prev?.ad_spend || 0) + (bb.prev?.ad_spend || 0);
    const wowAd = (db.wow?.ad_spend || 0) + (bb.wow?.ad_spend || 0);
    const yoyAd = db.yoy && bb.yoy ? db.yoy.ad_spend + bb.yoy.ad_spend : null;
    const prevPr = db.prev?.est_profit !== null && bb.prev?.est_profit !== null ? (db.prev?.est_profit || 0) + (bb.prev?.est_profit || 0) : null;
    const wowPr = db.wow?.est_profit !== null && bb.wow?.est_profit !== null ? (db.wow?.est_profit || 0) + (bb.wow?.est_profit || 0) : null;
    const yoyPr = db.yoy && bb.yoy && db.yoy.est_profit !== null && bb.yoy.est_profit !== null ? db.yoy.est_profit + bb.yoy.est_profit : null;

    const prevMer = prevAd > 0 ? prevNet / prevAd : null;
    const wowMer = wowAd > 0 ? wowNet / wowAd : null;
    const yoyMer = yoyAd && yoyAd > 0 ? yoyNet / yoyAd : null;
    const prevMgn = prevNet > 0 && prevPr !== null ? (prevPr / prevNet) * 100 : null;
    const wowMgn = wowNet > 0 && wowPr !== null ? (wowPr / wowNet) * 100 : null;
    const yoyMgn = yoyNet && yoyPr !== null ? (yoyPr / yoyNet) * 100 : null;

    return {
      cur,
      cmp: {
        dod_label: db.cmp.dod_label,
        wow_label: db.cmp.wow_label,
        yoy_label: db.cmp.yoy_label,
        tgt_label: db.cmp.tgt_label,
        dod_sales: pctDelta(cur.net_sales, prevNet),
        wow_sales: pctDelta(cur.net_sales, wowNet),
        yoy_sales: pctDelta(cur.net_sales, yoyNet),
        tgt_sales: pctDelta(cur.net_sales, (ct.net_sales / 31) * cur.daysCount),
        dod_profit: pctDelta(cur.est_profit, prevPr),
        wow_profit: pctDelta(cur.est_profit, wowPr),
        yoy_profit: pctDelta(cur.est_profit, yoyPr),
        tgt_profit: pctDelta(cur.est_profit, (ct.contrib_profit / 31) * (cur.alignedDays || cur.daysCount)),
        dod_margin: ppDelta(cur.est_margin_pct, prevMgn),
        wow_margin: ppDelta(cur.est_margin_pct, wowMgn),
        yoy_margin: ppDelta(cur.est_margin_pct, yoyMgn),
        tgt_margin: ppDelta(cur.est_margin_pct, ct.contrib_margin_pct),
        dod_ad: pctDelta(cur.ad_spend, prevAd),
        wow_ad: pctDelta(cur.ad_spend, wowAd),
        yoy_ad: pctDelta(cur.ad_spend, yoyAd),
        tgt_ad: pctDelta(cur.ad_spend, (ct.ad_spend / 31) * (cur.alignedDays || cur.daysCount)),
        dod_mer: pctDelta(cur.mer_net, prevMer),
        wow_mer: pctDelta(cur.mer_net, wowMer),
        yoy_mer: pctDelta(cur.mer_net, yoyMer),
        tgt_mer: pctDelta(cur.mer_net, ct.mer),
      },
    };
  }

  // ---------- Header & Live Pulse Ticker ----------
  function renderHeaderMeta() {
    const m = state.raw.meta;
    const range = resolveDateRange();
    $("metaDateRange").textContent = `当前窗口：${range.label}`;
    $("metaLastSync").textContent = `MCP 快照：${m.observed_at_pacific.slice(5, 16).replace("T", " ")} PT`;

    // Nav alert & tracker badges
    const p0Cnt = state.raw.anomalies_v4.filter((a) => a.priority === "P0").length;
    $("navAlertCount").textContent = `${p0Cnt} P0 / ${state.raw.anomalies_v4.length}`;
    $("navTrackerCount").textContent = String(state.followups.length + getAllProjects().length);

    // Compact Live Pulse + Dec 29 Latest Closed Ticker
    const rp = state.raw.realtime_pulse;
    const d29D = state.raw.daily_90d.DELLA.find((x) => x.day === "2026-12-29") || {};
    const d29B = state.raw.daily_90d.BELLEZE.find((x) => x.day === "2026-12-29") || {};
    $("livePulseBanner").innerHTML = `
      <div class="pulse-left">
        <span class="pulse-dot"></span>
        <span><strong>昨日闭日 (12-29 PT)</strong>：双品牌净销 <strong>${fmtUSD((d29D.net_sales || 0) + (d29B.net_sales || 0), 2)}</strong>（DELLA ${fmtUSD(d29D.net_sales, 2)} / 退货 ${fmtUSD(d29D.returns, 2)} · BELLEZE ${fmtUSD(d29B.net_sales, 2)}）</span>
        <span>|</span>
        <span><strong>今日盘中 (${rp.metric_date_pacific} ${rp.observed_at_pacific.slice(11, 16)} PT)</strong>：实时广告 DELLA ${fmtUSD(rp.brands.DELLA.ad_spend, 2)} · BELLEZE ${fmtUSD(rp.brands.BELLEZE.ad_spend, 2)}</span>
      </div>
      <div class="pulse-right">全源闭日对账截至 ${m.latest_full_closed_day} · Shopify 闭日截至 ${m.latest_shopify_closed_day}</div>
    `;
  }

  // ---------- Follow-up Ticket Integration ----------
  function addFollowupFromAnomaly(anom) {
    if (state.followups.some((f) => f.source_id === anom.id)) {
      showToast("该异常已在团队跟进事项中");
      return;
    }
    state.followups.unshift({
      id: "fu-" + Date.now(),
      source_id: anom.id,
      brand: anom.brand,
      priority: anom.priority,
      title: anom.title,
      impact_label: anom.impact_label,
      owner: anom.owners,
      status: "待跟进",
      created_at: new Date().toISOString().slice(0, 10),
    });
    saveFollowups();
    renderHeaderMeta();
    renderCurrentTab();
    showToast("已加入团队跟进事项（首页与经验库页同步可见）");
  }

  // ---------- SCREEN 1: 双品牌实时经营总览 ----------
  function renderOverview() {
    const range = resolveDateRange();
    const db = getBrandPeriodBundle("DELLA", range);
    const bb = getBrandPeriodBundle("BELLEZE", range);
    const cb = combineBundles(db, bb);
    const active = state.brand === "DELLA" ? db : state.brand === "BELLEZE" ? bb : cb;
    const c = active.cur;
    const cmp = active.cmp;

    const dpD = state.raw.dual_profit.DELLA;
    const dpB = state.raw.dual_profit.BELLEZE;
    const bookedTot = state.brand === "DELLA" ? dpD.actual_booked_profit : state.brand === "BELLEZE" ? dpB.actual_booked_profit : dpD.actual_booked_profit + dpB.actual_booked_profit;
    const bookedSales = state.brand === "DELLA" ? dpD.actual_booked_sales : state.brand === "BELLEZE" ? dpB.actual_booked_sales : dpD.actual_booked_sales + dpB.actual_booked_sales;
    const bookedRate = bookedSales > 0 ? (bookedTot / bookedSales) * 100 : 0;

    const adRedlineBreached = c.ad_ratio_pct !== null && c.ad_ratio_pct > c.redline_pct;
    const merHeadroom = c.mer_net !== null ? c.mer_net - c.breakeven_mer : null;

    // 15 Core Rows for Section 01 Table (DELLA | BELLEZE | 双品牌合计)
    const dc = db.cur, bc = bb.cur, cc = cb.cur;
    const core15 = [
      { name: "净销售额", bold: true, d: fmtUSD(dc.net_sales, 2), b: fmtUSD(bc.net_sales, 2), all: fmtUSD(cc.net_sales, 2), sub: `DELLA 环比 ${db.cmp.dod_sales !== null ? (db.cmp.dod_sales > 0 ? "+" : "") + db.cmp.dod_sales.toFixed(1) + "%" : "—"} · YoY ${db.cmp.yoy_sales !== null ? (db.cmp.yoy_sales > 0 ? "+" : "") + db.cmp.yoy_sales.toFixed(1) + "%" : "—"}` },
      { name: "总销售额", d: fmtUSD(dc.total_sales, 2), b: fmtUSD(bc.total_sales, 2), all: fmtUSD(cc.total_sales, 2) },
      { name: "订单量", d: fmtInt(dc.orders), b: fmtInt(bc.orders), all: fmtInt(cc.orders) },
      { name: "商品销售毛额", d: fmtUSD(dc.gross_sales, 2), b: fmtUSD(bc.gross_sales, 2), all: fmtUSD(cc.gross_sales, 2) },
      { name: "折扣调整", d: fmtUSD(dc.discounts, 2), b: fmtUSD(bc.discounts, 2), all: fmtUSD(cc.discounts, 2) },
      { name: "退货调整", warnIfNeg: true, d: fmtSignedUSD(dc.returns, 2), b: fmtSignedUSD(bc.returns, 2), all: fmtSignedUSD(cc.returns, 2), sub: "含历史订单当日退款，需结合下方「退货前 MER」共同研判" },
      { name: "Google Ads", d: dc.google_spend !== null ? fmtUSD(dc.google_spend, 2) : "12-29同步中", b: bc.google_spend !== null ? fmtUSD(bc.google_spend, 2) : "12-29同步中", all: cc.google_spend !== null ? fmtUSD(cc.google_spend, 2) : "12-29同步中" },
      { name: "Meta Ads", d: dc.meta_spend !== null ? fmtUSD(dc.meta_spend, 2) : "—", b: bc.meta_spend !== null ? fmtUSD(bc.meta_spend, 2) : "—", all: cc.meta_spend !== null ? fmtUSD(cc.meta_spend, 2) : "—" },
      { name: "Bing Ads", d: dc.bing_spend !== null ? fmtUSD(dc.bing_spend, 2) : "—", b: bc.bing_tz_diff ? "时区不同(北京)" : (bc.bing_spend !== null ? fmtUSD(bc.bing_spend, 2) : "—"), all: "—", sub: "DELLA 按美西 PT 对齐；BELLEZE Bing 按北京时间单列披露" },
      { name: "广告总花费", d: fmtUSD(dc.ad_spend, 2) + (dc.partialAd ? "*" : ""), b: fmtUSD(bc.ad_spend, 2) + (bc.partialAd ? "*" : ""), all: fmtUSD(cc.ad_spend, 2) + (cc.partialAd ? "*" : ""), sub: cc.partialAd ? "*12-29 Google 闭日同步中，当前为 Meta+Bing 已出花费" : (bc.pinterest_spend > 0 ? `含 BELLEZE Pinterest $${bc.pinterest_spend.toFixed(0)}` : "") },
      {
        name: "广告费占比 (红线：D≤17% / B≤21%)", bold: true,
        d: dc.ad_ratio_pct !== null ? `<span class="tag ${dc.ad_ratio_pct > 17 ? "bad" : "ok"}">${fmtPct(dc.ad_ratio_pct, 2)}</span>` : "同步中",
        b: bc.ad_ratio_pct !== null ? `<span class="tag ${bc.ad_ratio_pct > 21 ? "bad" : "ok"}">${fmtPct(bc.ad_ratio_pct, 2)}</span>` : "同步中",
        all: cc.ad_ratio_pct !== null ? `<span class="tag ${cc.ad_ratio_pct > cc.redline_pct ? "bad" : "ok"}">${fmtPct(cc.ad_ratio_pct, 2)}</span>` : "同步中",
      },
      {
        name: "全站 MER（净销 / 退货前）", bold: true,
        d: dc.mer_net !== null ? `<strong>${fmtX(dc.mer_net)}</strong> <span class="panel-sub">/ 退货前 ${fmtX(dc.mer_pre_ret)}</span>` : "同步中",
        b: bc.mer_net !== null ? `<strong>${fmtX(bc.mer_net)}</strong> <span class="panel-sub">/ 退货前 ${fmtX(bc.mer_pre_ret)}</span>` : "同步中",
        all: cc.mer_net !== null ? `<strong>${fmtX(cc.mer_net)}</strong> <span class="panel-sub">/ 退货前 ${fmtX(cc.mer_pre_ret)}</span>` : "同步中",
      },
      { name: "广告前贡献利润率", d: fmtPct(dc.pre_ad_margin_pct, 2), b: fmtPct(bc.pre_ad_margin_pct, 2), all: fmtPct(cc.pre_ad_margin_pct, 2), sub: range.preset === "yesterday" ? "12-29 按当日成交 SKU 加权成本实测" : "基于 MSKU 成本表与利润表实测" },
      { name: "广告后预估利润", bold: true, d: dc.est_profit !== null ? fmtUSD(dc.est_profit, 0) : "同步中", b: bc.est_profit !== null ? fmtUSD(bc.est_profit, 0) : "同步中", all: cc.est_profit !== null ? fmtUSD(cc.est_profit, 0) : "同步中" },
      { name: "广告后预估利润率", bold: true, d: dc.est_margin_pct !== null ? fmtPct(dc.est_margin_pct, 2) : "同步中", b: bc.est_margin_pct !== null ? fmtPct(bc.est_margin_pct, 2) : "同步中", all: cc.est_margin_pct !== null ? fmtPct(cc.est_margin_pct, 2) : "同步中" },
    ];

    function renderBrandExecCard(brandKey, bundleObj) {
      const x = bundleObj.cur;
      const cfg = state.raw.strategy[brandKey];
      const cls = brandKey === "DELLA" ? "della" : "belleze";
      const headroom = x.mer_net !== null ? x.mer_net - x.breakeven_mer : null;
      const marginSpace = x.ad_ratio_pct !== null ? x.pre_ad_margin_pct - x.ad_ratio_pct : null;
      const posOf = (mer) => Math.min(96, Math.max(4, ((mer || 0) / 8.5) * 100));
      return `
        <div class="brand-exec-card ${cls}">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;">
            <div>
              <div style="display:flex;align-items:center;gap:6px;">
                <span class="brand-pill ${cls}">${brandKey}</span>
                <strong>${brandKey} 经营表现与红线安全空间</strong>
              </div>
              <div class="panel-sub" style="margin-top:3px;">策略：<strong>${esc(cfg.strategy_focus)}</strong> · 广告费率红线 <strong>≤${cfg.ad_ratio_redline_pct}%</strong>（MER ≥ ${cfg.redline_mer}x）</div>
            </div>
            <span class="tag ${x.ad_ratio_pct !== null ? (x.ad_ratio_pct > cfg.ad_ratio_redline_pct ? "bad" : "ok") : "warn"}">
              ${x.ad_ratio_pct !== null ? (x.ad_ratio_pct > cfg.ad_ratio_redline_pct ? `超红线 +${(x.ad_ratio_pct - cfg.ad_ratio_redline_pct).toFixed(2)}pp` : `红线内 (${x.ad_ratio_pct.toFixed(1)}%)`) : "Google 12-29 同步中"}
            </span>
          </div>

          <!-- ① 退款及退货调整前后两套效率指标 -->
          <div class="mer-dual-box">
            <div><div class="kv-label">折后退货前销售额</div><div class="kv-val">${fmtUSD(x.pre_return_sales, 0)}</div></div>
            <div><div class="kv-label">退货调整 / 净销</div><div class="kv-val">${fmtUSD(x.net_sales, 0)}</div><div class="fcast-sub" style="color:${x.returns < -500 ? "var(--critical)" : "var(--ink-muted)"};">退货 ${fmtSignedUSD(x.returns, 0)}</div></div>
            <div><div class="kv-label">退货调整前 MER</div><div class="kv-val" style="color:var(--accent);">${x.mer_pre_ret !== null ? fmtX(x.mer_pre_ret) : "同步中"}</div><div class="fcast-sub">剔除历史退款干扰</div></div>
            <div><div class="kv-label">净销售 MER</div><div class="kv-val">${x.mer_net !== null ? fmtX(x.mer_net) : "同步中"}</div><div class="fcast-sub">实际经营结果</div></div>
          </div>

          <!-- ② 广告前利润率 + ③ 盈亏平衡 MER 安全空间 -->
          <div class="safety-meter">
            <div style="display:flex;justify-content:space-between;font-size:12px;flex-wrap:wrap;gap:6px;">
              <span>广告前利润率 <strong>${fmtPct(x.pre_ad_margin_pct, 2)}</strong> → 盈亏平衡 MER <strong>${fmtX(x.breakeven_mer)}</strong></span>
              <span>距亏损空间：<strong style="color:${headroom === null ? "inherit" : headroom >= 0.8 ? "var(--positive)" : headroom >= 0 ? "var(--warning)" : "var(--critical)"};">${headroom !== null && marginSpace !== null ? `${headroom >= 0 ? "+" : ""}${headroom.toFixed(2)}x (${marginSpace >= 0 ? "+" : ""}${marginSpace.toFixed(2)}pp)` : "待同步"}</strong></span>
            </div>
            <div class="safety-track">
              <div class="safety-pin be" style="left:${posOf(x.breakeven_mer)}%;" title="盈亏平衡 MER ${x.breakeven_mer.toFixed(2)}x"></div>
              <div class="safety-pin rl" style="left:${posOf(cfg.redline_mer)}%;" title="策略红线 MER ${cfg.redline_mer}x"></div>
              ${x.mer_net !== null ? `<div class="safety-pin cur" style="left:${posOf(x.mer_net)}%;" title="当前净销 MER ${x.mer_net.toFixed(2)}x"></div>` : ""}
            </div>
            <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--ink-muted);">
              <span>🔴 保本 ${x.breakeven_mer.toFixed(2)}x</span>
              <span>🟠 策略红线 ${cfg.redline_mer}x (${cfg.ad_ratio_redline_pct}%)</span>
              <span>🔵 当前 ${x.mer_net !== null ? x.mer_net.toFixed(2) + "x" : "—"}</span>
            </div>
          </div>
        </div>
      `;
    }

    // Monthly progress summary (for Wireframe Row 3)
    const m = state.raw.meta;
    const mtdD = getBrandPeriodBundle("DELLA", { preset: "mtd", start: "2026-12-01", end: "2026-12-29", days: 29, isRealtime: false }).cur;
    const mtdB = getBrandPeriodBundle("BELLEZE", { preset: "mtd", start: "2026-12-01", end: "2026-12-29", days: 29, isRealtime: false }).cur;
    const tg = state.brand === "DELLA" ? getBrandTargets("DELLA") : state.brand === "BELLEZE" ? getBrandTargets("BELLEZE") : getCombinedTargets();
    const mtdSalesNow = state.brand === "DELLA" ? mtdD.net_sales : state.brand === "BELLEZE" ? mtdB.net_sales : mtdD.net_sales + mtdB.net_sales;
    const mtdAdNow = state.brand === "DELLA" ? mtdD.ad_spend : state.brand === "BELLEZE" ? mtdB.ad_spend : mtdD.ad_spend + mtdB.ad_spend;
    const timePct = (m.days_elapsed_shopify / m.days_in_month) * 100;
    const salesAch = tg.net_sales > 0 ? (mtdSalesNow / tg.net_sales) * 100 : 0;
    const profitAch = tg.contrib_profit > 0 ? (bookedTot / tg.contrib_profit) * 100 : 0;
    const budgetAch = tg.ad_spend > 0 ? (mtdAdNow / tg.ad_spend) * 100 : 0;

    // Top 5 Anomalies & Top 5 Opportunities
    const topAnoms = state.raw.anomalies_v4.filter((a) => state.brand === "ALL" || a.brand === state.brand).slice(0, 5);
    const topOpps = state.raw.opportunities_v4.filter((o) => state.brand === "ALL" || o.brand === "ALL" || o.brand === state.brand).slice(0, 5);

    // Quick Omnichannel & Top SKU Risk snippets
    const chSnapB = state.brand === "BELLEZE" ? "BELLEZE" : "DELLA";
    const quickChs = state.raw.omnichannel[chSnapB].channels.filter((x) => x.orders > 0).sort((a, b) => b.sales - a.sales).slice(0, 5);
    const quickSkus = state.raw.product_analysis_v4.items.filter((x) => state.brand === "ALL" || x.brand === state.brand).slice(0, 5);
    const riskSkus = state.raw.product_analysis_v4.items
      .filter((x) => (state.brand === "ALL" || x.brand === state.brand) && x.mtd_sales > 500 && ((x.dos_days !== null && x.dos_days <= 60) || x.profit_usd < -500))
      .slice(0, 5);

    $("tab-overview").innerHTML = `
      <!-- WIREFRAME ROW 1: 5 Hero Executive KPI Cards (each with 4 comparisons!) -->
      <div class="exec-kpi-5">
        <div class="exec-kpi-card accent-line">
          <div class="exec-kpi-head"><span>净销售额</span><span class="tag">${fmtInt(c.orders)} 单</span></div>
          <div>
            <div class="exec-kpi-val">${fmtUSD(c.net_sales, 0)}</div>
            <div class="exec-kpi-sub">退货前 ${fmtUSD(c.pre_return_sales, 0)} · 退货 ${fmtSignedUSD(c.returns, 0)}</div>
          </div>
          <div class="cmp-4-grid">
            <div class="cmp-item"><span>${cmp.dod_label}</span>${cmpSpan(cmp.dod_sales)}</div>
            <div class="cmp-item"><span>${cmp.wow_label}</span>${cmpSpan(cmp.wow_sales)}</div>
            <div class="cmp-item"><span>${cmp.yoy_label}</span>${cmpSpan(cmp.yoy_sales)}</div>
            <div class="cmp-item"><span>${cmp.tgt_label}</span>${cmpSpan(cmp.tgt_sales)}</div>
          </div>
        </div>

        <div class="exec-kpi-card ${c.est_profit !== null && c.est_profit >= 0 ? "ok-line" : "alert-redline"}">
          <div class="exec-kpi-head"><span>广告后预估利润</span><span class="tag ok">双口径</span></div>
          <div>
            <div class="exec-kpi-val">${c.est_profit !== null ? fmtUSD(c.est_profit, 0) : "同步中"}</div>
            <div class="exec-kpi-sub">实际核算(MSKU至12-29): <strong>${fmtUSD(bookedTot, 0)}</strong></div>
          </div>
          <div class="cmp-4-grid">
            <div class="cmp-item"><span>${cmp.dod_label}</span>${cmpSpan(cmp.dod_profit)}</div>
            <div class="cmp-item"><span>${cmp.wow_label}</span>${cmpSpan(cmp.wow_profit)}</div>
            <div class="cmp-item"><span>${cmp.yoy_label}</span>${cmpSpan(cmp.yoy_profit)}</div>
            <div class="cmp-item"><span>${cmp.tgt_label}</span>${cmpSpan(cmp.tgt_profit)}</div>
          </div>
        </div>

        <div class="exec-kpi-card">
          <div class="exec-kpi-head"><span>广告后利润率</span><span class="tag">广告前 ${fmtPct(c.pre_ad_margin_pct, 1)}</span></div>
          <div>
            <div class="exec-kpi-val">${c.est_margin_pct !== null ? fmtPct(c.est_margin_pct, 2) : "同步中"}</div>
            <div class="exec-kpi-sub">财务实算净利率: <strong>${fmtPct(bookedRate, 2)}</strong></div>
          </div>
          <div class="cmp-4-grid">
            <div class="cmp-item"><span>${cmp.dod_label}</span>${cmpSpan(cmp.dod_margin, { type: "pp" })}</div>
            <div class="cmp-item"><span>${cmp.wow_label}</span>${cmpSpan(cmp.wow_margin, { type: "pp" })}</div>
            <div class="cmp-item"><span>${cmp.yoy_label}</span>${cmpSpan(cmp.yoy_margin, { type: "pp" })}</div>
            <div class="cmp-item"><span>${cmp.tgt_label}</span>${cmpSpan(cmp.tgt_margin, { type: "pp" })}</div>
          </div>
        </div>

        <div class="exec-kpi-card ${adRedlineBreached ? "alert-redline" : "ok-line"}">
          <div class="exec-kpi-head"><span>广告总花费</span><span class="tag ${adRedlineBreached ? "bad" : "ok"}">${c.ad_ratio_pct !== null ? `占比 ${c.ad_ratio_pct.toFixed(1)}% / 红线${c.redline_pct.toFixed(0)}%` : "同步中"}</span></div>
          <div>
            <div class="exec-kpi-val">${fmtUSD(c.ad_spend, 0)}</div>
            <div class="exec-kpi-sub">Google ${c.google_spend !== null ? fmtUSD(c.google_spend, 0) : "同步中"} · Meta ${fmtUSD(c.meta_spend, 0)}</div>
          </div>
          <div class="cmp-4-grid">
            <div class="cmp-item"><span>${cmp.dod_label}</span>${cmpSpan(cmp.dod_ad, { invertGood: true })}</div>
            <div class="cmp-item"><span>${cmp.wow_label}</span>${cmpSpan(cmp.wow_ad, { invertGood: true })}</div>
            <div class="cmp-item"><span>${cmp.yoy_label}</span>${cmpSpan(cmp.yoy_ad, { invertGood: true })}</div>
            <div class="cmp-item"><span>${cmp.tgt_label}</span>${cmpSpan(cmp.tgt_ad, { invertGood: true })}</div>
          </div>
        </div>

        <div class="exec-kpi-card ${merHeadroom !== null && merHeadroom < 0.5 ? "alert-redline" : "ok-line"}">
          <div class="exec-kpi-head"><span>全站 MER</span><span class="tag ${merHeadroom !== null && merHeadroom >= 0.5 ? "ok" : "warn"}">保本 ${fmtX(c.breakeven_mer)}</span></div>
          <div>
            <div class="exec-kpi-val">${c.mer_net !== null ? fmtX(c.mer_net) : "同步中"}</div>
            <div class="exec-kpi-sub">退货前 MER: <strong>${c.mer_pre_ret !== null ? fmtX(c.mer_pre_ret) : "—"}</strong> · 余量 ${merHeadroom !== null ? (merHeadroom >= 0 ? "+" : "") + merHeadroom.toFixed(2) + "x" : "—"}</div>
          </div>
          <div class="cmp-4-grid">
            <div class="cmp-item"><span>${cmp.dod_label}</span>${cmpSpan(cmp.dod_mer)}</div>
            <div class="cmp-item"><span>${cmp.wow_label}</span>${cmpSpan(cmp.wow_mer)}</div>
            <div class="cmp-item"><span>${cmp.yoy_label}</span>${cmpSpan(cmp.yoy_mer)}</div>
            <div class="cmp-item"><span>${cmp.tgt_label}</span>${cmpSpan(cmp.tgt_mer)}</div>
          </div>
        </div>
      </div>

      <!-- WIREFRAME ROW 2: DELLA vs BELLEZE Strategy, Pre-Return MER & Safety Space Cards -->
      <div class="grid-2">
        ${renderBrandExecCard("DELLA", db)}
        ${renderBrandExecCard("BELLEZE", bb)}
      </div>

      <!-- 01. 核心经营指标 15 行双品牌对照表 -->
      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title"><span class="sec-num">01</span> 经营核心指标双品牌明细 — ${esc(range.label)}</h2>
            <div class="panel-sub">完整拆解商品毛额 → 折扣 → 退货 → 净销与各广告平台花费，同步展示广告费红线（DELLA ≤17% / BELLEZE ≤21%）与双效率 MER</div>
          </div>
          <div class="pill-group">
            <button class="btn btn-sm" data-preset-jump="yesterday">一键看昨日 12-29 精确表</button>
            <button class="btn btn-sm" data-preset-jump="today">看今日盘中实时</button>
          </div>
        </div>
        <div class="panel-body">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>核心指标</th>
                  <th class="num">DELLA</th>
                  <th class="num">BELLEZE</th>
                  <th class="num">双品牌合计</th>
                </tr>
              </thead>
              <tbody>
                ${core15
                  .map(
                    (r) => `<tr class="${r.bold ? "row-highlight" : ""}">
                      <td>
                        <strong>${esc(r.name)}</strong>
                        ${r.sub ? `<div class="panel-sub">${esc(r.sub)}</div>` : ""}
                      </td>
                      <td class="num">${r.bold ? `<strong>${r.d}</strong>` : r.d}</td>
                      <td class="num">${r.bold ? `<strong>${r.b}</strong>` : r.b}</td>
                      <td class="num">${r.bold ? `<strong>${r.all}</strong>` : r.all}</td>
                    </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- 双套利润体系对账卡片 (Realtime Estimated vs Actual Booked + Calibration Variance) -->
      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">双套利润核算体系（实时预估决策口径 vs 财务实际核算口径）</h2>
            <div class="panel-sub">当日决策看「实时预估利润」，月度复盘与绩效考核看「实际核算利润」，并持续追踪估算偏差</div>
          </div>
        </div>
        <div class="panel-body">
          <div class="dual-profit-grid">
            <div class="dp-box est">
              <div class="kv-label">第一套 · 实时预估利润（12/1–28 全源对齐）</div>
              <div class="kv-val" style="font-size:19px;margin:4px 0;">DELLA ${fmtUSD(dpD.realtime_est_mtd_28_profit, 0)} (${dpD.realtime_est_mtd_28_rate_pct}%) · BELLEZE ${fmtUSD(dpB.realtime_est_mtd_28_profit, 0)} (${dpB.realtime_est_mtd_28_rate_pct}%)</div>
              <div class="panel-sub">12-29 当日 SKU 加权广告前利润率：DELLA <strong>${dpD.d29_sku_weighted_pre_ad_pct}%</strong>（SKU匹配 ${dpD.d29_sku_cost_coverage_pct}%）/ BELLEZE <strong>${dpB.d29_sku_weighted_pre_ad_pct}%</strong>（SKU匹配 ${dpB.d29_sku_cost_coverage_pct}%）</div>
            </div>
            <div class="dp-box act">
              <div class="kv-label">第二套 · 实际核算利润（公司 MSKU 成本表 · 截至 12-29）</div>
              <div class="kv-val" style="font-size:19px;margin:4px 0;color:var(--positive);">DELLA ${fmtUSD(dpD.actual_booked_profit, 0)} (${dpD.actual_booked_rate_pct}%) · BELLEZE ${fmtUSD(dpB.actual_booked_profit, 0)} (${dpB.actual_booked_rate_pct}%)</div>
              <div class="panel-sub">双品牌合计财务账面实算净利润 <strong>${fmtUSD(dpD.actual_booked_profit + dpB.actual_booked_profit, 0)}</strong>（账面净销 ${fmtUSD(dpD.actual_booked_sales + dpB.actual_booked_sales, 0)}）</div>
            </div>
            <div class="dp-box var">
              <div class="kv-label">预估 vs 实际偏差校准（持续校正估算模型）</div>
              <div class="kv-val" style="font-size:19px;margin:4px 0;">DELLA ${dpD.variance_pp >= 0 ? "+" : ""}${dpD.variance_pp}pp · BELLEZE ${dpB.variance_pp >= 0 ? "+" : ""}${dpB.variance_pp}pp</div>
              <div class="panel-sub">实算高于预估（差异主因：MSKU表截至12-29发货入账跨期 & 退货时点差异），说明当前预估模型偏保守安全。</div>
            </div>
          </div>
        </div>
      </div>

      <!-- WIREFRAME ROW 3: Monthly Progress Summary + Daily Trend Chart -->
      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">本月经营进度速览 &amp; 每日营收/广告/MER 走势</h2>
            <div class="panel-sub">本月已过 ${m.days_elapsed_shopify}/${m.days_in_month} 天（时间进度 ${timePct.toFixed(1)}%）；点击右侧按钮进入第二屏查看 DELLA 季节性+气温校正预测</div>
          </div>
          <button class="btn btn-primary btn-sm" data-jump-tab="targets">进入第二屏：目标与月底预测 →</button>
        </div>
        <div class="panel-body">
          <div class="forecast-grid" style="margin-top:0;padding-top:0;border-top:none;margin-bottom:14px;">
            <div class="fcast-box"><div class="kv-label">时间进度</div><div class="kv-val">${timePct.toFixed(1)}%</div><div class="fcast-sub">剩余 ${m.days_remaining_shopify} 天</div></div>
            <div class="fcast-box"><div class="kv-label">销售目标达成</div><div class="kv-val" style="color:${salesAch >= timePct - 5 ? "var(--positive)" : "var(--critical)"};">${salesAch.toFixed(1)}%</div><div class="fcast-sub">${fmtUSD(mtdSalesNow, 0)} / ${fmtUSD(tg.net_sales, 0)}</div></div>
            <div class="fcast-box"><div class="kv-label">利润目标达成 (实算)</div><div class="kv-val" style="color:${profitAch >= timePct - 5 ? "var(--positive)" : "var(--critical)"};">${profitAch.toFixed(1)}%</div><div class="fcast-sub">${fmtUSD(bookedTot, 0)} / ${fmtUSD(tg.contrib_profit, 0)}</div></div>
            <div class="fcast-box"><div class="kv-label">广告预算消耗</div><div class="kv-val" style="color:${budgetAch > timePct + 3 ? "var(--critical)" : "var(--positive)"};">${budgetAch.toFixed(1)}%</div><div class="fcast-sub">${fmtUSD(mtdAdNow, 0)} / ${fmtUSD(tg.ad_spend, 0)}</div></div>
          </div>
          <div id="chartOverviewDaily" class="chart-box-sm"></div>
        </div>
      </div>

      <!-- WIREFRAME ROW 4: Today's Top 5 Anomalies ($ Impact) | Top 5 Growth Opportunities -->
      <div class="grid-2">
        <div class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">🔴 经营异常 TOP 5（按影响金额排序）</h2>
              <div class="panel-sub">优先聚焦影响金额最大的问题，点击查看排查详情或加入跟进</div>
            </div>
            <button class="btn btn-sm" data-jump-tab="alerts">全部 ${state.raw.anomalies_v4.length} 项 →</button>
          </div>
          <div class="panel-body">
            ${topAnoms
              .map(
                (a) => `<div class="compact-item">
                  <div class="compact-item-head">
                    <div>
                      <span class="tag ${a.priority.toLowerCase()}">${a.priority}</span>
                      <span class="brand-pill ${a.brand === "DELLA" ? "della" : "belleze"}" style="margin-left:4px;">${a.brand}</span>
                      <span class="tag" style="margin-left:4px;">${esc(a.category)}</span>
                    </div>
                    <strong style="color:var(--critical);font-size:12px;">${esc(a.impact_label)}</strong>
                  </div>
                  <div style="font-size:13px;font-weight:650;margin-bottom:3px;">${esc(a.title)}</div>
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                    <span class="panel-sub">跟进人：${esc(a.owners)}</span>
                    <button class="btn btn-ghost btn-sm" data-quick-fu="${esc(a.id)}">+ 加入跟进</button>
                  </div>
                </div>`
              )
              .join("")}
          </div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">🚀 增长机会 TOP 5（高确定性增量）</h2>
              <div class="panel-sub">系统从商品矩阵、高 ROAS 素材、AI Referral 与站内搜空中自动提取</div>
            </div>
            <button class="btn btn-sm" data-jump-tab="products">进入商品分析 →</button>
          </div>
          <div class="panel-body">
            ${topOpps
              .map(
                (o) => `<div class="compact-item">
                  <div class="compact-item-head">
                    <div>
                      <span class="brand-pill ${o.brand === "BELLEZE" ? "belleze" : "della"}">${o.brand === "ALL" ? "双品牌" : o.brand}</span>
                      <span class="tag ok" style="margin-left:4px;">${esc(o.upside_label)}</span>
                    </div>
                    <button class="btn btn-ghost btn-sm" data-jump-tab="${o.jump_tab}">下钻 →</button>
                  </div>
                  <div style="font-size:13px;font-weight:650;margin-bottom:2px;">${esc(o.title)}</div>
                  <div class="panel-sub">${esc(o.detail)}</div>
                </div>`
              )
              .join("")}
          </div>
        </div>
      </div>

      <!-- WIREFRAME ROW 5: Quick Omnichannel + Quick Top SKUs & Risk -->
      <div class="grid-2">
        <div class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">全渠道流量与出单快照（${chSnapB} · 本月）</h2>
              <div class="panel-sub">Shopify 原生末次非直接归因，点击进入第三屏切换三视角归因</div>
            </div>
            <button class="btn btn-sm" data-jump-tab="channels">进入第三屏 →</button>
          </div>
          <div class="panel-body">
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>渠道</th><th class="num">流量</th><th class="num">订单</th><th class="num">销售额</th><th class="num">ROAS</th></tr></thead>
                <tbody>
                  ${quickChs
                    .map(
                      (ch) => `<tr>
                        <td><strong>${esc(ch.label)}</strong></td>
                        <td class="num">${fmtInt(ch.sessions)}</td>
                        <td class="num">${fmtInt(ch.orders)}</td>
                        <td class="num"><strong>${fmtUSD(ch.sales, 0)}</strong></td>
                        <td class="num">${ch.roas !== null ? fmtX(ch.roas) : "—"}</td>
                      </tr>`
                    )
                    .join("")}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">核心商品销售 &amp; 库存/亏损风险快照</h2>
              <div class="panel-sub">点击进入第五屏切换 8 大商品经营排行榜与集中度分析</div>
            </div>
            <button class="btn btn-sm" data-jump-tab="products">进入第五屏 →</button>
          </div>
          <div class="panel-body">
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>风险/主力 SKU</th><th class="num">12月净销</th><th class="num">利润率</th><th class="num">可售天数</th></tr></thead>
                <tbody>
                  ${(riskSkus.length ? riskSkus : quickSkus)
                    .map(
                      (s) => `<tr>
                        <td><span class="brand-pill ${s.brand === "DELLA" ? "della" : "belleze"}">${s.brand}</span> <span class="mono"><strong>${esc(s.sku)}</strong></span></td>
                        <td class="num">${fmtUSD(s.mtd_sales, 0)}</td>
                        <td class="num"><span class="tag ${s.profit_margin_pct < 0 ? "bad" : "ok"}">${fmtPct(s.profit_margin_pct, 1)}</span></td>
                        <td class="num">${s.dos_days !== null ? (s.dos_days <= 45 ? `<span class="tag bad">${s.dos_days}天</span>` : `${s.dos_days}天`) : "—"}</td>
                      </tr>`
                    )
                    .join("")}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      <!-- WIREFRAME ROW 6: AI Executive Analysis | Team Follow-ups | Pending Leader Decisions -->
      <div class="grid-3">
        <div class="panel">
          <div class="panel-header"><h2 class="panel-title">🤖 AI 经营分析摘要</h2></div>
          <div class="panel-body" style="font-size:12.5px;line-height:1.65;color:var(--ink-secondary);">
            <div class="compact-item"><strong>1. 规模与红线判断：</strong>DELLA 12月已超去年全月（$1.016M vs $984K），但广告费率 20.3% 突破 17% 红线（多花 ~$32.8K）；BELLEZE 广告费率 23.4% 略超 21% 红线。</div>
            <div class="compact-item"><strong>2. 退货干扰拆解：</strong>DELLA 12/28–29 退货调整达 -$8,751，单日「退货前 MER」明显优于「净销 MER」，切忌把历史退款误判为当日广告恶化。</div>
            <div class="compact-item"><strong>3. 结构性增长亮点：</strong>BELLEZE 12/28 自然搜索出 7 单 + AI Referral 2 单，Meta 视频/Catalog ROAS 9x–16x；DELLA Multi-Zone 净利率达 16.1% 远超单联 1.8%。</div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <h2 class="panel-title">📋 团队跟进事项 (${state.followups.length})</h2>
            <button class="btn btn-ghost btn-sm" data-jump-tab="tracker">管理 →</button>
          </div>
          <div class="panel-body">
            ${
              state.followups.length
                ? state.followups
                    .slice(0, 4)
                    .map(
                      (f) => `<div class="compact-item">
                        <div class="compact-item-head">
                          <span class="tag ${f.priority.toLowerCase()}">${f.priority} · ${f.brand}</span>
                          <span class="tag ${f.status === "已完成" ? "ok" : "warn"}">${esc(f.status)}</span>
                        </div>
                        <div style="font-size:12.5px;font-weight:600;">${esc(f.title)}</div>
                        <div class="panel-sub">${esc(f.owner)} · ${esc(f.impact_label)}</div>
                      </div>`
                    )
                    .join("")
                : `<div class="empty-state" style="padding:18px;">暂无已加入跟进事项，点击上方异常卡片「+ 加入跟进」即可建立团队闭环。</div>`
            }
          </div>
        </div>

        <div class="panel">
          <div class="panel-header"><h2 class="panel-title">⚡ 待负责人决策事项 (${state.raw.decisions_v4.length})</h2></div>
          <div class="panel-body">
            ${state.raw.decisions_v4
              .map(
                (dec) => `<div class="compact-item">
                  <div class="compact-item-head">
                    <span class="tag ${dec.urgency.toLowerCase()}">${dec.urgency}</span>
                    <span class="brand-pill ${dec.brand === "DELLA" ? "della" : "belleze"}">${dec.brand}</span>
                  </div>
                  <div style="font-size:12.5px;font-weight:700;margin-bottom:3px;">${esc(dec.title)}</div>
                  <div class="panel-sub">${esc(dec.options)}</div>
                </div>`
              )
              .join("")}
          </div>
        </div>
      </div>
    `;

    // Bind events
    document.querySelectorAll("[data-jump-tab]").forEach((el) => {
      el.addEventListener("click", () => switchTab(el.dataset.jumpTab));
    });
    document.querySelectorAll("[data-preset-jump]").forEach((el) => {
      el.addEventListener("click", () => setDatePreset(el.dataset.presetJump));
    });
    document.querySelectorAll("[data-quick-fu]").forEach((el) => {
      el.addEventListener("click", () => {
        const found = state.raw.anomalies_v4.find((x) => x.id === el.dataset.quickFu);
        if (found) addFollowupFromAnomaly(found);
      });
    });

    // Render Overview Daily Trend Chart (Dec 1 ~ Dec 29)
    const dRows = state.raw.daily_90d.DELLA.filter((r) => r.day >= "2026-12-01");
    const bRows = state.raw.daily_90d.BELLEZE.filter((r) => r.day >= "2026-12-01");
    const days = dRows.map((r) => r.day.slice(5));
    const salesSer = dRows.map((r, i) => {
      const ds = r.net_sales || 0, bs = (bRows[i] || {}).net_sales || 0;
      return Math.round(state.brand === "DELLA" ? ds : state.brand === "BELLEZE" ? bs : ds + bs);
    });
    const adSer = dRows.map((r, i) => {
      const da = r.ad_complete ? r.ad_spend : null;
      const ba = (bRows[i] || {}).ad_complete ? bRows[i].ad_spend : null;
      if (state.brand === "DELLA") return da !== null ? Math.round(da) : null;
      if (state.brand === "BELLEZE") return ba !== null ? Math.round(ba) : null;
      return da !== null && ba !== null ? Math.round(da + ba) : null;
    });
    const merSer = salesSer.map((s, i) => (adSer[i] && adSer[i] > 0 ? Number((s / adSer[i]).toFixed(2)) : null));
    const pal = palette();
    mountChart("chartOverviewDaily", {
      tooltip: { trigger: "axis" },
      legend: { data: ["净销售额 ($)", "广告花费 ($)", "全站 MER"], textStyle: { color: pal.text }, bottom: 0 },
      grid: { left: 56, right: 56, top: 24, bottom: 36 },
      xAxis: { type: "category", data: days, axisLabel: { color: pal.text } },
      yAxis: [
        { type: "value", axisLabel: { color: pal.text, formatter: (v) => (v >= 1000 ? (v / 1000).toFixed(0) + "k" : v) }, splitLine: { lineStyle: { color: pal.grid } } },
        { type: "value", axisLabel: { color: pal.text, formatter: "{value}x" }, splitLine: { show: false } },
      ],
      series: [
        { name: "净销售额 ($)", type: "bar", data: salesSer, itemStyle: { color: pal.cobalt, borderRadius: [3, 3, 0, 0] } },
        { name: "广告花费 ($)", type: "bar", data: adSer, itemStyle: { color: pal.amber, borderRadius: [3, 3, 0, 0] } },
        {
          name: "全站 MER", type: "line", yAxisIndex: 1, smooth: true, data: merSer,
          itemStyle: { color: pal.green }, lineStyle: { width: 2.5 },
          markLine: {
            silent: true,
            symbol: "none",
            data: [
              { yAxis: c.breakeven_mer, lineStyle: { type: "dashed", color: pal.red }, label: { position: "insideEndBottom", formatter: `保本 ${c.breakeven_mer.toFixed(2)}x`, color: pal.red } },
              { yAxis: c.redline_mer, lineStyle: { type: "dotted", color: pal.amber }, label: { position: "insideEndTop", formatter: `红线 ${c.redline_mer.toFixed(2)}x`, color: pal.amber } },
            ],
          },
        },
      ],
    });
  }

  // ---------- SCREEN 2: 本月经营目标完成情况 ----------
  function renderTargetsTab() {
    const m = state.raw.meta;
    const mtdRange = { preset: "mtd", start: "2026-12-01", end: "2026-12-29", days: 29, isRealtime: false };
    const mtdD = getBrandPeriodBundle("DELLA", mtdRange).cur;
    const mtdB = getBrandPeriodBundle("BELLEZE", mtdRange).cur;

    const dt = getBrandTargets("DELLA");
    const bt = getBrandTargets("BELLEZE");
    const ct = getCombinedTargets();

    const dpD = state.raw.dual_profit.DELLA;
    const dpB = state.raw.dual_profit.BELLEZE;
    const seaD = state.raw.seasonality.DELLA;
    const seaB = state.raw.seasonality.BELLEZE;

    const timePct = (m.days_elapsed_shopify / m.days_in_month) * 100;
    const remDays = m.days_remaining_shopify; // 2 days left (Dec 30-31)

    function calcBrandForecast(mtd, t, dp, sea, cfg) {
      const salesAch = t.net_sales > 0 ? (mtd.net_sales / t.net_sales) * 100 : 0;
      const profitNow = dp.actual_booked_profit;
      const profitAch = t.contrib_profit > 0 ? (profitNow / t.contrib_profit) * 100 : 0;
      const budgetAch = t.ad_spend > 0 ? (mtd.ad_spend / t.ad_spend) * 100 : 0;

      // Linear projection vs Seasonality + Weather adjusted projection!
      const linSales = (mtd.net_sales / m.days_elapsed_shopify) * m.days_in_month;
      const seaFactor = sea.yoy_rem_2d_ratio * (1 + (sea.weather_adj_pct || 0) / 100);
      const adjSales = mtd.net_sales * (1 + seaFactor);
      const adjProfit = profitNow * (adjSales / (mtd.net_sales || 1));

      const salesGap = Math.max(0, t.net_sales - mtd.net_sales);
      const profitGap = Math.max(0, t.contrib_profit - profitNow);
      const remBudget = t.ad_spend - mtd.ad_spend;
      const reqDailySales = remDays > 0 ? salesGap / remDays : 0;
      const reqDailyProfit = remDays > 0 ? profitGap / remDays : 0;
      const reqMer = remBudget > 0 && salesGap > 0 ? salesGap / remBudget : null;
      const reqMargin = salesGap > 0 ? (profitGap / salesGap) * 100 : null;
      const redlineRemAd = Math.max(0, salesGap * (cfg.ad_ratio_redline_pct / 100));

      return {
        salesAch, profitNow, profitAch, budgetAch, linSales, adjSales, adjProfit,
        salesGap, profitGap, remBudget, reqDailySales, reqDailyProfit, reqMer, reqMargin, redlineRemAd,
      };
    }

    const fD = calcBrandForecast(mtdD, dt, dpD, seaD, state.raw.strategy.DELLA);
    const fB = calcBrandForecast(mtdB, bt, dpB, seaB, state.raw.strategy.BELLEZE);

    const totMtdSales = mtdD.net_sales + mtdB.net_sales;
    const totProfitNow = fD.profitNow + fB.profitNow;
    const totAdNow = mtdD.ad_spend + mtdB.ad_spend;
    const totAdjSales = fD.adjSales + fB.adjSales;
    const totAdjProfit = fD.adjProfit + fB.adjProfit;
    const totSalesGap = Math.max(0, ct.net_sales - totMtdSales);
    const totProfitGap = Math.max(0, ct.contrib_profit - totProfitNow);

    const tableRows13 = [
      ["月度销售目标", fmtUSD(dt.net_sales, 0), fmtUSD(bt.net_sales, 0), fmtUSD(ct.net_sales, 0)],
      ["本月累计净销售额 (12/1–29)", `<strong>${fmtUSD(mtdD.net_sales, 2)}</strong>`, `<strong>${fmtUSD(mtdB.net_sales, 2)}</strong>`, `<strong>${fmtUSD(totMtdSales, 2)}</strong>`],
      ["销售目标达成率", `<span class="tag ${fD.salesAch >= timePct - 5 ? "ok" : "bad"}">${fD.salesAch.toFixed(1)}%</span>`, `<span class="tag ${fB.salesAch >= timePct - 5 ? "ok" : "bad"}">${fB.salesAch.toFixed(1)}%</span>`, `<strong>${(totMtdSales / ct.net_sales * 100).toFixed(1)}%</strong>`],
      ["月度利润目标", fmtUSD(dt.contrib_profit, 0), fmtUSD(bt.contrib_profit, 0), fmtUSD(ct.contrib_profit, 0)],
      ["本月利润累计（实际核算 MSKU）", `<strong>${fmtUSD(fD.profitNow, 0)}</strong> (${dpD.actual_booked_rate_pct}%)`, `<strong>${fmtUSD(fB.profitNow, 0)}</strong> (${dpB.actual_booked_rate_pct}%)`, `<strong>${fmtUSD(totProfitNow, 0)}</strong>`],
      ["利润目标达成率", `<span class="tag ${fD.profitAch >= timePct - 5 ? "ok" : "bad"}">${fD.profitAch.toFixed(1)}%</span>`, `<span class="tag ${fB.profitAch >= timePct - 5 ? "ok" : "bad"}">${fB.profitAch.toFixed(1)}%</span>`, `<strong>${(totProfitNow / ct.contrib_profit * 100).toFixed(1)}%</strong>`],
      ["月度广告预算（按 17% / 21% 红线）", fmtUSD(dt.ad_spend, 0), fmtUSD(bt.ad_spend, 0), fmtUSD(ct.ad_spend, 0)],
      ["广告预算消耗率 (12/1–28)", `<span class="tag ${fD.budgetAch > timePct ? "bad" : "ok"}">${fD.budgetAch.toFixed(1)}% (${fmtUSD(mtdD.ad_spend, 0)})</span>`, `<span class="tag ${fB.budgetAch > timePct ? "warn" : "ok"}">${fB.budgetAch.toFixed(1)}% (${fmtUSD(mtdB.ad_spend, 0)})</span>`, `<strong>${(totAdNow / ct.ad_spend * 100).toFixed(1)}% (${fmtUSD(totAdNow, 0)})</strong>`],
      ["月度时间进度", `${timePct.toFixed(1)}% (${m.days_elapsed_shopify}/31天)`, `${timePct.toFixed(1)}% (${m.days_elapsed_shopify}/31天)`, `${timePct.toFixed(1)}%`],
      ["预计月底销售额（季节+气温校正）", `<strong>${fmtUSD(fD.adjSales, 0)}</strong> <span class="panel-sub">(线性 ${fmtUSD(fD.linSales, 0)})</span>`, `<strong>${fmtUSD(fB.adjSales, 0)}</strong> <span class="panel-sub">(线性 ${fmtUSD(fB.linSales, 0)})</span>`, `<strong>${fmtUSD(totAdjSales, 0)}</strong>`],
      ["预计月底利润", `<strong>${fmtUSD(fD.adjProfit, 0)}</strong>`, `<strong>${fmtUSD(fB.adjProfit, 0)}</strong>`, `<strong>${fmtUSD(totAdjProfit, 0)}</strong>`],
      ["剩余日均销售要求（剩 2 天）", fD.salesGap > 0 ? fmtUSD(fD.reqDailySales, 0) : "已达标", fB.salesGap > 0 ? fmtUSD(fB.reqDailySales, 0) : "已达标", totSalesGap > 0 ? fmtUSD(totSalesGap / remDays, 0) : "已达标"],
      ["剩余日均利润要求（剩 2 天）", fD.profitGap > 0 ? fmtUSD(fD.reqDailyProfit, 0) : "已达标", fB.profitGap > 0 ? fmtUSD(fB.reqDailyProfit, 0) : "已达标", totProfitGap > 0 ? fmtUSD(totProfitGap / remDays, 0) : "已达标"],
    ];

    function renderProgressCard(bName, f, sea, cfg) {
      const cls = bName === "DELLA" ? "della" : "belleze";
      const sStatus = f.salesAch >= timePct - 3 ? "ok" : f.salesAch >= timePct - 12 ? "warn" : "bad";
      const pStatus = f.profitAch >= timePct - 3 ? "ok" : f.profitAch >= timePct - 12 ? "warn" : "bad";
      const bStatus = f.budgetAch > timePct + 2 ? "bad" : f.budgetAch > timePct - 3 ? "warn" : "ok";
      const diag =
        f.budgetAch > f.salesAch + 5
          ? `⚠️ 广告预算消耗 (${f.budgetAch.toFixed(1)}%) 明显快于销售 (${f.salesAch.toFixed(1)}%) 与利润 (${f.profitAch.toFixed(1)}%) 达成进度——优先排查商品利润结构、折扣力度、集中退货与低效广告系列！`
          : `✅ 预算消耗与业绩进度基本匹配，最后 ${remDays} 天严守 ${cfg.ad_ratio_redline_pct}% 广告费率红线冲刺达标。`;
      return `
        <div class="brand-exec-card ${cls}">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
            <div><span class="brand-pill ${cls}">${bName}</span> <strong style="margin-left:6px;">${bName} 月度经营进度（2026-12）</strong></div>
            <span class="panel-sub">${esc(cfg.strategy_focus)}</span>
          </div>
          <div class="pacing-bars">
            <div class="pacing-row">
              <div class="pacing-label-row"><span><strong>时间进度</strong>（已过 ${m.days_elapsed_shopify}/31 天）</span><strong>${timePct.toFixed(1)}%</strong></div>
              <div class="pacing-track"><div class="pacing-fill time" style="width:${Math.min(100, timePct)}%;"></div></div>
            </div>
            <div class="pacing-row">
              <div class="pacing-label-row"><span><strong>销售目标</strong></span><span><strong>${f.salesAch.toFixed(1)}%</strong> ${sStatus === "bad" ? "🔴" : sStatus === "warn" ? "🟠" : "🟢"}</span></div>
              <div class="pacing-track"><div class="pacing-fill ${sStatus}" style="width:${Math.min(100, f.salesAch)}%;"></div><div class="pacing-marker" style="left:${Math.min(100, timePct)}%;"></div></div>
            </div>
            <div class="pacing-row">
              <div class="pacing-label-row"><span><strong>利润目标</strong></span><span><strong>${f.profitAch.toFixed(1)}%</strong> ${pStatus === "bad" ? "🔴" : pStatus === "warn" ? "🟠" : "🟢"}</span></div>
              <div class="pacing-track"><div class="pacing-fill ${pStatus}" style="width:${Math.min(100, f.profitAch)}%;"></div><div class="pacing-marker" style="left:${Math.min(100, timePct)}%;"></div></div>
            </div>
            <div class="pacing-row">
              <div class="pacing-label-row"><span><strong>广告预算消耗</strong></span><span><strong>${f.budgetAch.toFixed(1)}%</strong> ${bStatus === "bad" ? "🔴" : bStatus === "warn" ? "🟠" : "🟢"}</span></div>
              <div class="pacing-track"><div class="pacing-fill ${bStatus}" style="width:${Math.min(100, f.budgetAch)}%;"></div><div class="pacing-marker" style="left:${Math.min(100, timePct)}%;"></div></div>
            </div>
          </div>
          <div class="disclaimer-note" style="margin-top:12px;">${diag}</div>
        </div>
      `;
    }

    $("tab-targets").innerHTML = `
      <div class="grid-2">
        ${renderProgressCard("DELLA", fD, seaD, state.raw.strategy.DELLA)}
        ${renderProgressCard("BELLEZE", fB, seaB, state.raw.strategy.BELLEZE)}
      </div>

      <!-- 13-Metric Target Completion Table -->
      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title"><span class="sec-num">02</span> 本月经营目标完成情况总表（2026-12）</h2>
            <div class="panel-sub">目标支持随时自定义修改并即时重算达成率、缺口与剩余日均要求；本月净销售额已精确对齐至 12-29 美西闭日</div>
          </div>
          <button class="btn btn-primary btn-sm" id="btnTargetsEditInline">${hasCustomTargets() ? "已自定义目标 · 修改" : "设置月度目标"}</button>
        </div>
        <div class="panel-body">
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>指标</th><th class="num">DELLA</th><th class="num">BELLEZE</th><th class="num">双品牌合计</th></tr></thead>
              <tbody>
                ${tableRows13.map((r) => `<tr><td><strong>${r[0]}</strong></td><td class="num">${r[1]}</td><td class="num">${r[2]}</td><td class="num">${r[3]}</td></tr>`).join("")}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- 6-Dimension End-of-Month Forecast + DELLA Seasonality & NOAA Weather Adjustment -->
      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">月底预测模块（含 DELLA HVAC 季节性、去年同期曲线与 NOAA 气温校正）</h2>
            <div class="panel-sub">摒弃简单线性外推，结合 2025-12 末两日真实放量系数与美国订单加权气温预测给出可执行冲刺指标</div>
          </div>
        </div>
        <div class="panel-body">
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>预测项目</th><th>DELLA（规模增长·稳利润 · 17%红线）</th><th>BELLEZE（扩大销售规模 · 21%红线）</th></tr></thead>
              <tbody>
                <tr><td><strong>按当前趋势预测</strong></td><td>季节+气温校正月底销 <strong>${fmtUSD(fD.adjSales, 0)}</strong> / 利润 <strong>${fmtUSD(fD.adjProfit, 0)}</strong>（较 2025-12 全月 ${fmtUSD(seaD.yoy_dec_total, 0)} 同比 <strong>${((fD.adjSales / seaD.yoy_dec_total - 1) * 100).toFixed(1)}%</strong>）</td><td>趋势预测月底销 <strong>${fmtUSD(fB.adjSales, 0)}</strong> / 利润 <strong>${fmtUSD(fB.adjProfit, 0)}</strong>（${seaB.yoy_dec_total > 0 ? `较 2025-12 全月 ${fmtUSD(seaB.yoy_dec_total, 0)} 同比 ${((fB.adjSales / seaB.yoy_dec_total - 1) * 100).toFixed(1)}%` : "2025-12 尚无同口径数据，按本月日均外推"}）</td></tr>
                <tr><td><strong>目标缺口</strong></td><td>销售缺口 <strong>${fmtUSD(fD.salesGap, 0)}</strong> · 利润缺口 <strong>${fmtUSD(fD.profitGap, 0)}</strong></td><td>销售缺口 <strong>${fmtUSD(fB.salesGap, 0)}</strong> · 利润缺口 <strong>${fmtUSD(fB.profitGap, 0)}</strong></td></tr>
                <tr><td><strong>剩余可用广告预算</strong></td><td>按月度预算剩余 <strong>${fmtUSD(fD.remBudget, 0)}</strong>（严守 17% 红线对应缺口上限 ${fmtUSD(fD.redlineRemAd, 0)}）</td><td>按月度预算剩余 <strong>${fmtUSD(fB.remBudget, 0)}</strong>（严守 21% 红线对应缺口上限 ${fmtUSD(fB.redlineRemAd, 0)}）</td></tr>
                <tr><td><strong>达标日均要求（剩 ${remDays} 天）</strong></td><td>日均需完成净销 <strong>${fmtUSD(fD.reqDailySales, 0)}</strong> / 利润 <strong>${fmtUSD(fD.reqDailyProfit, 0)}</strong></td><td>日均需完成净销 <strong>${fmtUSD(fB.reqDailySales, 0)}</strong> / 利润 <strong>${fmtUSD(fB.reqDailyProfit, 0)}</strong></td></tr>
                <tr><td><strong>剩余期间效率要求 (MER)</strong></td><td>${fD.reqMer !== null ? `需达 <strong>${fmtX(fD.reqMer)}</strong>（策略红线 ≥ 5.88x / 保本 3.74x）` : "预算余额不足，需严控低效花费"}</td><td>${fB.reqMer !== null ? `需达 <strong>${fmtX(fB.reqMer)}</strong>（策略红线 ≥ 4.76x / 保本 3.32x）` : "预算余额不足，需优先倾斜高 ROAS 视频/Catalog"}</td></tr>
                <tr><td><strong>剩余期间利润率要求</strong></td><td>${fD.reqMargin !== null ? `剩余销售额需保持 <strong>${fmtPct(fD.reqMargin, 1)}</strong> 净利率（多推 16.1% Multi-Zone）` : "已达利润目标"}</td><td>${fB.reqMargin !== null ? `剩余销售额需保持 <strong>${fmtPct(fB.reqMargin, 1)}</strong> 净利率` : "已达利润目标"}</td></tr>
              </tbody>
            </table>
          </div>

          <div class="disclaimer-note" style="margin-top:14px;">
            🌡️ <strong>DELLA 季节性与 NOAA 气温校正依据</strong>：${esc(seaD.model_note)}
            <div class="weather-strip">
              ${(seaD.forecast_days || [])
                .map(
                  (w) => `<div class="weather-day">
                    <div class="mono"><strong>${w.day.slice(5)}</strong></div>
                    <div style="font-size:15px;font-weight:800;margin:2px 0;">${w.tavg_f}°F</div>
                    <div class="panel-sub">较常年 <strong style="color:${w.anomaly_f < 0 ? "var(--accent)" : "var(--warning)"};">${w.anomaly_f >= 0 ? "+" : ""}${w.anomaly_f}°F</strong></div>
                    <div class="panel-sub">HDD65: ${w.hdd65}</div>
                  </div>`
                )
                .join("")}
            </div>
          </div>
        </div>
      </div>
    `;

    $("btnTargetsEditInline")?.addEventListener("click", openTargetsDrawer);
  }

  // ---------- SCREEN 3: 全渠道流量和出单分析 (3 Attribution Perspectives x 12 Channels) ----------
  function renderChannelsTab() {
    if (state.brand === "DELLA" || state.brand === "BELLEZE") state.chBrand = state.brand;
    const b = state.chBrand;
    const omni = state.raw.omnichannel[b];
    const w = state.chWindow;
    const winLabels = { mtd: "本月 MTD (12/1–29)", "14d": "近14天", "7d": "近7天", d29: "昨日 12-29", d28: "12-28 闭日", nov: "上月 2026-11" };

    // Calculate total orders for active window
    const rows = omni.channels.map((ch) => {
      const wObj = ch.windows[w] || { orders: ch.orders, sales: ch.sales };
      const useMtd = w === "mtd";
      const ords = state.chView === "align_attribuly" ? ch.align_orders : wObj.orders;
      const sales = state.chView === "align_attribuly" ? ch.align_sales : wObj.sales;
      const sp = useMtd ? ch.spend : null;
      const cpa = sp && ords > 0 ? sp / ords : null;
      const roas = sp && sp > 0 ? sales / sp : null;
      const cvr = useMtd && ch.sessions > 0 ? (ords / ch.sessions) * 100 : null;
      return { ...ch, dispOrders: ords, dispSales: sales, dispSpend: sp, dispCpa: cpa, dispRoas: roas, dispCvr: cvr };
    });

    const b28 = state.raw.omnichannel.BELLEZE.d28_snapshot;
    const d28 = state.raw.omnichannel.DELLA.d28_snapshot;

    $("tab-channels").innerHTML = `
      <!-- 3 Attribution Perspectives Guidance Card -->
      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title"><span class="sec-num">03</span> 全渠道流量与出单分析 — 三种归因视角体系</h2>
            <div class="panel-sub">严禁将 Google / Meta / Bing 平台自报转化直接相加（存在跨平台重复认领）；按管理用途清晰隔离三套口径</div>
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <div class="mini-seg" id="chBrandSeg">
              <button class="mini-seg-btn ${b === "DELLA" ? "active" : ""}" data-cb="DELLA">DELLA 渠道表</button>
              <button class="mini-seg-btn ${b === "BELLEZE" ? "active" : ""}" data-cb="BELLEZE">BELLEZE 渠道表</button>
            </div>
            <div class="mini-seg" id="chViewSeg">
              <button class="mini-seg-btn ${state.chView === "shopify" ? "active" : ""}" data-cv="shopify">① Shopify 原生归因 (12渠道)</button>
              <button class="mini-seg-btn ${state.chView === "align_attribuly" ? "active" : ""}" data-cv="align_attribuly">② Align vs Attribuly 对照</button>
              <button class="mini-seg-btn ${state.chView === "platform" ? "active" : ""}" data-cv="platform">③ 广告平台自报表现</button>
            </div>
          </div>
        </div>
        <div class="panel-body">
          <div class="playbook-banner" style="margin-bottom:12px;">
            <div><strong>视角 ① 真实经营结果 + Shopify 归因</strong><br/>确认全站真实订单与销售额，末次访问归因且非直接访问时对 Direct 降权（单数严格守恒）</div>
            <div><strong>视角 ② 第一方归因 (Align v2 / Attribuly)</strong><br/>判断各渠道新客/老客贡献权重与多触点转化价值，用于预算结构分配</div>
            <div><strong>视角 ③ 广告平台自报 (Google / Meta / Bing)</strong><br/>仅供投手优化出价与素材测试，<strong>严禁跨平台累加替代全站订单</strong></div>
          </div>

          ${
            state.chView === "platform"
              ? `<div class="table-wrap">
                  <table class="data-table">
                    <thead><tr><th>广告平台自报口径（不可跨平台相加）</th><th class="num">统计期花费</th><th class="num">点击</th><th class="num">平台自报转化</th><th class="num">平台自报回款</th><th class="num">平台 CPA</th><th class="num">平台 ROAS</th><th>统计窗口</th></tr></thead>
                    <tbody>
                      ${omni.platform_reported
                        .map(
                          (p) => `<tr>
                            <td><strong>${esc(p.channel)}</strong></td>
                            <td class="num"><strong>${fmtUSD(p.spend, 0)}</strong>${p.spend_mtd ? `<div class="panel-sub">MTD 实花 ${fmtUSD(p.spend_mtd, 0)}</div>` : ""}</td>
                            <td class="num">${fmtInt(p.clicks)}</td>
                            <td class="num">${p.conversions}</td>
                            <td class="num"><strong>${fmtUSD(p.revenue, 0)}</strong></td>
                            <td class="num">${p.cpa !== null ? fmtUSD(p.cpa, 0) : "—"}</td>
                            <td class="num"><span class="tag ${p.roas >= 4 ? "ok" : p.roas < 2.5 ? "bad" : "warn"}">${p.roas !== null ? fmtX(p.roas) : "—"}</span></td>
                            <td class="panel-sub">${esc(p.window)}</td>
                          </tr>`
                        )
                        .join("")}
                    </tbody>
                  </table>
                </div>`
              : state.chView === "align_attribuly"
              ? `<div class="table-wrap">
                  <table class="data-table">
                    <thead><tr><th>12 大标准渠道</th><th class="num">Shopify 原生单量</th><th class="num">Align v2 归因单</th><th class="num">Align 归因额</th><th class="num">Align 新客 / 老客</th><th class="num">Attribuly 归因单</th><th class="num">Attribuly 归因额</th><th class="num">官方实花 (MTD)</th></tr></thead>
                    <tbody>
                      ${rows
                        .map(
                          (r) => `<tr>
                            <td><strong>${esc(r.label)}</strong></td>
                            <td class="num">${fmtInt(r.orders)}</td>
                            <td class="num"><strong>${fmtInt(r.align_orders)}</strong></td>
                            <td class="num"><strong>${fmtUSD(r.align_sales, 0)}</strong></td>
                            <td class="num">${fmtInt(r.new_orders)} 新 / ${fmtInt(r.returning_orders)} 老</td>
                            <td class="num">${fmtInt(r.attribuly_orders)}</td>
                            <td class="num">${fmtUSD(r.attribuly_sales, 0)}</td>
                            <td class="num">${r.spend ? fmtUSD(r.spend, 0) : "—"}</td>
                          </tr>`
                        )
                        .join("")}
                    </tbody>
                  </table>
                </div>`
              : `
                <div class="toolbar-row">
                  <div class="pill-group" id="chWinPills">
                    ${Object.entries(winLabels)
                      .map(([k, lbl]) => `<button class="filter-pill ${w === k ? "active" : ""}" data-cw="${k}">${lbl}</button>`)
                      .join("")}
                  </div>
                  <span class="panel-sub">👆 点击任意渠道行，展开新老客拆分、新客 CAC、加购/跳出率、客单价与主要落地页</span>
                </div>
                <div class="table-wrap">
                  <table class="data-table">
                    <thead>
                      <tr>
                        <th>渠道（点击展开下钻）</th>
                        <th class="num">流量 (GA4 MTD)</th>
                        <th class="num">流量占比</th>
                        <th class="num">订单 (${winLabels[w]})</th>
                        <th class="num">销售额</th>
                        <th class="num">CVR</th>
                        <th class="num">花费 (MTD)</th>
                        <th class="num">CPA</th>
                        <th class="num">ROAS</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${rows
                        .map((r) => {
                          const isExp = Boolean(state.expandedCh[b + "_" + r.code]);
                          const isHighlight = r.code === "ai_referral" || r.code === "organic_search";
                          return `
                            <tr class="${isHighlight ? "row-highlight" : ""}" data-ch-toggle="${r.code}" style="cursor:pointer;">
                              <td><strong>${esc(r.label)}</strong> ${r.code === "ai_referral" ? `<span class="tag ok">GEO新增长</span>` : ""}</td>
                              <td class="num">${fmtInt(r.sessions)}</td>
                              <td class="num">${fmtPct(r.traffic_share_pct, 1)}</td>
                              <td class="num"><strong>${fmtInt(r.dispOrders)}</strong></td>
                              <td class="num"><strong>${fmtUSD(r.dispSales, 0)}</strong></td>
                              <td class="num">${r.dispCvr !== null ? fmtPct(r.dispCvr, 2) : "—"}</td>
                              <td class="num">${r.dispSpend ? fmtUSD(r.dispSpend, 0) : "—"}</td>
                              <td class="num">${r.dispCpa !== null ? fmtUSD(r.dispCpa, 0) : "—"}</td>
                              <td class="num">${r.dispRoas !== null ? `<span class="tag ${r.dispRoas >= 3.5 ? "ok" : "warn"}">${fmtX(r.dispRoas)}</span>` : "—"}</td>
                            </tr>
                            ${
                              isExp
                                ? `<tr class="alert-expand-row">
                                    <td colspan="9">
                                      <div class="five-q-meta">
                                        <div class="meta-chip-box"><div class="kv-label">新客 / 老客订单 (Align MTD)</div><div><strong>${fmtInt(r.new_orders)} 新客 · ${fmtInt(r.returning_orders)} 老客</strong></div></div>
                                        <div class="meta-chip-box"><div class="kv-label">新客获客成本 (New CAC)</div><div><strong>${r.new_cac !== null ? fmtUSD(r.new_cac, 0) : "免费/无官方花费"}</strong></div></div>
                                        <div class="meta-chip-box"><div class="kv-label">加购率 / 跳出率 (GA4)</div><div><strong>加购 ${r.atc_rate_pct !== null ? fmtPct(r.atc_rate_pct, 2) : "—"} · 跳出 ${r.bounce_rate_pct !== null ? fmtPct(r.bounce_rate_pct, 1) : "—"}</strong></div></div>
                                        <div class="meta-chip-box"><div class="kv-label">渠道客单价 (AOV) &amp; 趋势</div><div><strong>${r.aov !== null ? fmtUSD(r.aov, 0) : "—"}</strong> <span class="panel-sub">(近7日 ${fmtInt(r.windows["7d"].orders)}单 · 上月 ${fmtInt(r.windows.nov.orders)}单)</span></div></div>
                                      </div>
                                      <div class="grid-2" style="margin-bottom:0;">
                                        <div class="anom-list-box">
                                          <h5>主要流量来源 (GA4 Source / Medium)</h5>
                                          <ul>${(r.top_sources.length ? r.top_sources : [{ sm: "无细分来源", sessions: 0, purchases: 0 }]).map((s) => `<li><span class="mono">${esc(s.sm)}</span> — ${fmtInt(s.sessions)} 会话 / ${fmtInt(s.purchases)} 购买</li>`).join("")}</ul>
                                        </div>
                                        <div class="anom-list-box">
                                          <h5>主要落地页与多模型对比</h5>
                                          <ul>
                                            <li>多模型单数：首次归因 <strong>${fmtInt(r.first_visit_orders)}</strong> · 末次 <strong>${fmtInt(r.orders)}</strong> · 线性 <strong>${r.linear_orders}</strong></li>
                                            ${(r.top_landing_pages || []).slice(0, 3).map((lp) => `<li><span class="mono">${esc(lp.path)}</span>（${fmtInt(lp.sessions)} 会话 / ${fmtInt(lp.atc)} 加购）</li>`).join("")}
                                          </ul>
                                        </div>
                                      </div>
                                    </td>
                                  </tr>`
                                : ""
                            }`;
                        })
                        .join("")}
                    </tbody>
                  </table>
                </div>`
          }

          <div class="disclaimer-note">
            ✨ <strong>真实单日归因亮点 (2026-12-28 末次非直接归因)</strong>：BELLEZE 当天 18 笔订单中，<strong>自然搜索贡献 ${fmtInt(b28.organic_search)} 单、AI Referral 贡献 ${fmtInt(b28.ai_referral)} 单</strong>（合计占比 50%！）；DELLA 当天 24 笔订单由 Google (${fmtInt(d28.google_ads)})、Email (${fmtInt(d28.email_sms)})、Referral (${fmtInt(d28.referral)}) 与自然搜索 (${fmtInt(d28.organic_search)}) 均衡贡献。建议 SEO/GEO 团队持续强化 AI 搜索可见度！
          </div>
        </div>
      </div>
    `;

    $("chBrandSeg")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-cb]");
      if (btn) { state.chBrand = btn.dataset.cb; renderChannelsTab(); }
    });
    $("chViewSeg")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-cv]");
      if (btn) { state.chView = btn.dataset.cv; renderChannelsTab(); }
    });
    $("chWinPills")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-cw]");
      if (btn) { state.chWindow = btn.dataset.cw; renderChannelsTab(); }
    });
    document.querySelectorAll("[data-ch-toggle]").forEach((tr) => {
      tr.addEventListener("click", () => {
        const key = b + "_" + tr.dataset.chToggle;
        state.expandedCh[key] = !state.expandedCh[key];
        renderChannelsTab();
      });
    });
  }

  // ---------- SCREEN 4: 经营异常预警中心 (按影响金额 $ 排序!) ----------
  function renderAlertsTab() {
    const allAnoms = state.raw.anomalies_v4.filter((a) => state.brand === "ALL" || a.brand === state.brand);
    const filtered = allAnoms.filter((a) => {
      if (state.alertCatFilter !== "ALL" && a.category !== state.alertCatFilter) return false;
      if (state.alertPrioFilter !== "ALL" && a.priority !== state.alertPrioFilter) return false;
      return true;
    });
    const totImpact = filtered.reduce((acc, a) => acc + (a.impact_usd || 0), 0);
    const statusOpts = ["待处理", "排查中", "待分析", "待优化", "已解决"];

    $("tab-alerts").innerHTML = `
      <div class="kpi-grid-4">
        <div class="kpi-card"><div class="kpi-label"><span>当前筛选异常总数</span><span class="tag p0">按影响金额降序</span></div><div class="kpi-value">${filtered.length} 项</div><div class="kpi-sub">覆盖销售 / 广告 / 转化 / SEO / 利润 5 大类</div></div>
        <div class="kpi-card"><div class="kpi-label"><span>累计预估影响金额</span><span class="tag bad">高管优先排序依据</span></div><div class="kpi-value" style="color:var(--critical);">${fmtUSD(totImpact, 0)}</div><div class="kpi-sub">优先集中兵力解决影响金额 Top 3 问题</div></div>
        <div class="kpi-card"><div class="kpi-label"><span>P0 级紧急红线异常</span><span class="tag p0">立即处置</span></div><div class="kpi-value">${filtered.filter((a) => a.priority === "P0").length} 项</div><div class="kpi-sub">含广告费率超红线、高额支付拒付、退货亏损</div></div>
        <div class="kpi-card"><div class="kpi-label"><span>已转团队跟进事项</span><span class="tag ok">双向同步经验库</span></div><div class="kpi-value">${state.followups.length} 项</div><div class="kpi-sub">点击下方「加入跟进事项」立即落盘追踪</div></div>
      </div>

      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title"><span class="sec-num">04</span> 经营异常预警中心（按预估影响金额从大到小排列）</h2>
            <div class="panel-sub">每条异常自动整合多源线索（流量/设备加购/广告/退货/SKU），直接给出排查步骤、跟进人与证据明细</div>
          </div>
          <div class="pill-group" id="alertPrioBar">
            ${["ALL", "P0", "P1", "P2"].map((p) => `<button class="filter-pill ${state.alertPrioFilter === p ? "active" : ""}" data-ap="${p}">${p === "ALL" ? "全部级别" : p}</button>`).join("")}
          </div>
        </div>
        <div class="panel-body">
          <div class="toolbar-row">
            <div class="pill-group" id="alertCatBar">
              ${["ALL", "销售异常", "广告异常", "转化异常", "SEO异常", "利润异常"].map((cat) => `<button class="filter-pill ${state.alertCatFilter === cat ? "active" : ""}" data-ac="${cat}">${cat === "ALL" ? "全部 5 大异常类型" : cat}</button>`).join("")}
            </div>
          </div>

          ${
            filtered.length
              ? filtered
                  .map((a) => {
                    const isExp = Boolean(state.expandedAlerts[a.id]);
                    const curSt = state.alertStatuses[a.id] || a.default_status;
                    const inFu = state.followups.some((f) => f.source_id === a.id);
                    const dot = a.priority === "P0" ? "🔴" : a.priority === "P1" ? "🟠" : "🟡";
                    return `
                      <div class="anom-card ${a.priority.toLowerCase()}">
                        <div class="anom-top">
                          <div>
                            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:5px;">
                              <span class="tag ${a.priority.toLowerCase()}">${dot} ${a.priority}</span>
                              <span class="brand-pill ${a.brand === "DELLA" ? "della" : "belleze"}">${a.brand}</span>
                              <span class="tag">${esc(a.category)}</span>
                            </div>
                            <h3 style="margin:0 0 4px;font-size:15px;font-weight:750;">${esc(a.title)}</h3>
                            <div style="font-size:13px;color:var(--ink-secondary);">${esc(a.metric_compare)}</div>
                          </div>
                          <div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px;">
                            <span class="anom-impact-pill">💰 ${esc(a.impact_label)}</span>
                            <select class="status-select ${curSt === "已解决" ? "st-done" : curSt === "排查中" ? "st-doing" : "st-todo"}" data-ast="${esc(a.id)}">
                              ${statusOpts.map((o) => `<option value="${o}" ${curSt === o ? "selected" : ""}>${o}</option>`).join("")}
                            </select>
                          </div>
                        </div>

                        <div class="anom-cols">
                          <div class="anom-list-box">
                            <h5>🔍 系统发现（多源交叉线索）</h5>
                            <ul>${a.findings.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>
                          </div>
                          <div class="anom-list-box">
                            <h5>🛠️ 建议排查动作</h5>
                            <ul>${a.checklist.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>
                          </div>
                        </div>

                        <div class="anom-footer">
                          <span style="font-size:12.5px;"><strong>建议跟进人：</strong><span class="tag">${esc(a.owners)}</span></span>
                          <div style="display:flex;gap:8px;">
                            <button class="btn btn-sm" data-aexp="${esc(a.id)}">${isExp ? "收起详细数据 ▴" : "查看详细数据 ▾"}</button>
                            <button class="btn ${inFu ? "btn-ghost" : "btn-primary"} btn-sm" data-afu="${esc(a.id)}">${inFu ? "✓ 已在跟进事项" : "+ 加入跟进事项"}</button>
                          </div>
                        </div>

                        ${
                          isExp && a.table_rows && a.table_rows.length
                            ? `<div class="table-wrap" style="margin-top:12px;">
                                <table class="data-table">
                                  <thead><tr>${a.table_columns.map((col) => `<th>${esc(col)}</th>`).join("")}</tr></thead>
                                  <tbody>${a.table_rows.map((row) => `<tr>${row.map((cell) => `<td>${esc(cell)}</td>`).join("")}</tr>`).join("")}</tbody>
                                </table>
                              </div>`
                            : ""
                        }
                      </div>`;
                  })
                  .join("")
              : `<div class="empty-state">当前筛选条件下暂无异常项</div>`
          }
        </div>
      </div>
    `;

    $("alertCatBar")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-ac]");
      if (btn) { state.alertCatFilter = btn.dataset.ac; renderAlertsTab(); }
    });
    $("alertPrioBar")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-ap]");
      if (btn) { state.alertPrioFilter = btn.dataset.ap; renderAlertsTab(); }
    });
    document.querySelectorAll("[data-aexp]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.expandedAlerts[btn.dataset.aexp] = !state.expandedAlerts[btn.dataset.aexp];
        renderAlertsTab();
      });
    });
    document.querySelectorAll("[data-afu]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const found = state.raw.anomalies_v4.find((x) => x.id === btn.dataset.afu);
        if (found) addFollowupFromAnomaly(found);
      });
    });
    document.querySelectorAll("[data-ast]").forEach((sel) => {
      sel.addEventListener("change", () => {
        state.alertStatuses[sel.dataset.ast] = sel.value;
        try { localStorage.setItem(ALERT_STATUS_KEY, JSON.stringify(state.alertStatuses)); } catch {}
        renderAlertsTab();
        showToast(`异常状态已更新为「${sel.value}」`);
      });
    });
  }

  // ---------- SCREEN 5: 商品经营分析 (8 Rankings + 5 Concentration Metrics + Weekly Matrix) ----------
  function renderProductsTab() {
    const p4 = state.raw.product_analysis_v4;
    const pbMap = {};
    (p4.playbook || []).forEach((p) => { pbMap[p.code] = p; });

    const baseItems = p4.items.filter((x) => state.brand === "ALL" || x.brand === state.brand);
    const q = (state.prodSearch || "").trim().toLowerCase();
    const searched = q ? baseItems.filter((x) => x.sku.toLowerCase().includes(q) || x.title.toLowerCase().includes(q)) : baseItems;

    // 8 Executive Rankings + 9th Weekly Collaborative Matrix view!
    const RANK_MODES = [
      { id: "sales_top20", label: "销售额 TOP 20", desc: "哪些核心商品支撑着大盘生意" },
      { id: "profit_top20", label: "利润贡献 TOP 20", desc: "哪些商品真正在为公司赚钱" },
      { id: "growth_top20", label: "销售增长 TOP 20", desc: "近7天 vs 前7天正在快速起量的新潜力款" },
      { id: "decline_top20", label: "销售下滑 TOP 20", desc: "近7天 vs 前7天掉量明显的核心预警款" },
      { id: "ad_top20", label: "广告消耗 TOP 20", desc: "广告预算最集中的商品与投产比效率" },
      { id: "loss_top20", label: "亏损商品 TOP 20", desc: "正在侵蚀全站利润的负毛利/亏损 SKU" },
      { id: "high_cvr_low_traffic", label: "高转化低流量", desc: "具备放量机会的高利高转潜力款" },
      { id: "high_sales_low_stock", label: "高销量低库存", desc: "可能面临断货的高危爆款（立即控广告）" },
      { id: "weekly_matrix", label: "周会协同矩阵 (5策略)", desc: "全员共用跨岗协同策略表（广告/运营/SEO）" },
    ];

    let displayRows = searched.slice();
    const m = state.prodRankMode;
    if (m === "sales_top20") displayRows = displayRows.sort((a, b) => b.mtd_sales - a.mtd_sales).slice(0, 20);
    else if (m === "profit_top20") displayRows = displayRows.sort((a, b) => b.profit_usd - a.profit_usd).slice(0, 20);
    else if (m === "growth_top20") displayRows = displayRows.filter((x) => x.wow_delta_usd > 0).sort((a, b) => b.wow_delta_usd - a.wow_delta_usd).slice(0, 20);
    else if (m === "decline_top20") displayRows = displayRows.filter((x) => x.wow_delta_usd < 0).sort((a, b) => a.wow_delta_usd - b.wow_delta_usd).slice(0, 20);
    else if (m === "ad_top20") displayRows = displayRows.filter((x) => x.ad_spend > 0).sort((a, b) => b.ad_spend - a.ad_spend).slice(0, 20);
    else if (m === "loss_top20") displayRows = displayRows.filter((x) => x.profit_usd < 0 || x.profit_margin_pct < 0).sort((a, b) => a.profit_usd - b.profit_usd).slice(0, 20);
    else if (m === "high_cvr_low_traffic") displayRows = displayRows.filter((x) => x.strategy_code === "scale_gem" || (x.profit_margin_pct >= 10 && x.ad_spend < 400 && x.mtd_sales >= 2000)).sort((a, b) => b.mtd_sales - a.mtd_sales).slice(0, 25);
    else if (m === "high_sales_low_stock") displayRows = displayRows.filter((x) => x.strategy_code === "protect_stock" || (x.dos_days !== null && x.dos_days <= 60 && x.mtd_sales >= 1000)).sort((a, b) => (a.dos_days ?? 999) - (b.dos_days ?? 999)).slice(0, 25);
    else if (m === "weekly_matrix") {
      if (state.prodStrategyFilter !== "ALL") displayRows = displayRows.filter((x) => x.strategy_code === state.prodStrategyFilter);
      displayRows = displayRows.sort((a, b) => b.mtd_sales - a.mtd_sales);
    }

    // Concentration panel for active brand (or both side by side)
    const cD = p4.concentration.DELLA;
    const cB = p4.concentration.BELLEZE;
    const activeConc = state.brand === "BELLEZE" ? cB : cD;
    const concBrandLabel = state.brand === "ALL" ? "DELLA（右附 BELLEZE）" : state.brand;

    const stratCounts = {};
    baseItems.forEach((r) => { stratCounts[r.strategy_code] = (stratCounts[r.strategy_code] || 0) + 1; });

    const curModeObj = RANK_MODES.find((x) => x.id === m) || RANK_MODES[0];

    const catPnl = [
      ...(state.brand !== "BELLEZE" ? (state.raw.category_pnl.DELLA || []).map((x) => ({ ...x, brand: "DELLA" })) : []),
      ...(state.brand !== "DELLA" ? (state.raw.category_pnl.BELLEZE || []).map((x) => ({ ...x, brand: "BELLEZE" })) : []),
    ].sort((a, b) => (b.net_sales || 0) - (a.net_sales || 0));

    $("tab-products").innerHTML = `
      <!-- 商品集中度 5 大核心指标 -->
      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">商品集中度与核心依赖风险监控 — ${concBrandLabel}</h2>
            <div class="panel-sub">若头部少数商品贡献绝大部分利润，则其库存、广告和转化波动必须纳入最高优先级预警</div>
          </div>
          <button class="btn btn-sm" id="btnExportProdCsv">导出当前榜单 (CSV)</button>
        </div>
        <div class="panel-body">
          <div class="conc-grid-5">
            <div class="conc-box">
              <div class="kv-label">TOP 5 销售额占比</div>
              <div class="kv-val" style="font-size:20px;margin:4px 0;">${activeConc.top5_sales_share_pct}%</div>
              <div class="panel-sub">${state.brand === "ALL" ? `BELLEZE: ${cB.top5_sales_share_pct}%` : `覆盖 ${activeConc.sku_count} 款动销 SKU`}</div>
            </div>
            <div class="conc-box">
              <div class="kv-label">TOP 10 利润贡献占比</div>
              <div class="kv-val" style="font-size:20px;margin:4px 0;color:${activeConc.top10_profit_share_pct >= 65 ? "var(--warning)" : "var(--positive)"};">${activeConc.top10_profit_share_pct}%</div>
              <div class="panel-sub">${state.brand === "ALL" ? `BELLEZE: ${cB.top10_profit_share_pct}%` : "正利润 SKU 集中度"}</div>
            </div>
            <div class="conc-box">
              <div class="kv-label">TOP 10 广告花费占比</div>
              <div class="kv-val" style="font-size:20px;margin:4px 0;">${activeConc.top10_ad_share_pct}%</div>
              <div class="panel-sub">${state.brand === "ALL" ? `BELLEZE: ${cB.top10_ad_share_pct}%` : "Google Shopping 预算集中度"}</div>
            </div>
            <div class="conc-box">
              <div class="kv-label">新品销售额占比 (近半年)</div>
              <div class="kv-val" style="font-size:20px;margin:4px 0;">${activeConc.new_product_sales_share_pct}%</div>
              <div class="panel-sub">${state.brand === "ALL" ? `BELLEZE: ${cB.new_product_sales_share_pct}%` : "2026-07 后上线新品"}</div>
            </div>
            <div class="conc-box">
              <div class="kv-label">非广告商品销售额占比</div>
              <div class="kv-val" style="font-size:20px;margin:4px 0;color:var(--positive);">${activeConc.non_ad_sales_share_pct}%</div>
              <div class="panel-sub">${state.brand === "ALL" ? `BELLEZE: ${cB.non_ad_sales_share_pct}%` : "自然/站内关联转化贡献"}</div>
            </div>
          </div>
          <div class="panel-sub">🛡️ <strong>最高优先级守护 Top 3 利润单品（${state.brand === "BELLEZE" ? "BELLEZE" : "DELLA"}）</strong>：${(activeConc.top3_profit_skus || []).map((t) => `<span class="tag">${esc(t.sku)} (${fmtUSD(t.profit_usd, 0)}${t.dos_days !== null ? ` · ${t.dos_days}天` : ""})</span>`).join(" ")}</div>
        </div>
      </div>

      <!-- 05. 八大商品经营排行榜 + 周会协同矩阵 -->
      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title"><span class="sec-num">05</span> 商品经营排行榜 — ${esc(curModeObj.label)}</h2>
            <div class="panel-sub">${esc(curModeObj.desc)}（共展示 ${displayRows.length} 款 SKU）</div>
          </div>
          <input id="prodSearchInp" class="input" style="width:230px;padding:6px 10px;" placeholder="搜索 SKU / 商品名称..." value="${esc(state.prodSearch)}" />
        </div>
        <div class="panel-body">
          <div class="pill-group" id="prodRankBar" style="margin-bottom:14px;">
            ${RANK_MODES.map((rm) => `<button class="filter-pill ${m === rm.id ? "active" : ""}" data-rm="${rm.id}">${rm.label}</button>`).join("")}
          </div>

          ${
            m === "weekly_matrix"
              ? `<div class="strategy-cards" id="weeklyStratCards">
                  ${(p4.playbook || [])
                    .map(
                      (pb) => `<div class="strat-card ${state.prodStrategyFilter === pb.code ? "active" : ""}" data-ws="${pb.code}">
                        <div class="strat-head"><span class="tag ${pb.badge_cls}">${esc(pb.label)}</span><span class="strat-count">${stratCounts[pb.code] || 0}</span></div>
                        <div class="strat-actions">
                          <div><strong>广告：</strong>${esc(pb.ads_action)}</div>
                          <div><strong>运营：</strong>${esc(pb.ops_action)}</div>
                          <div><strong>SEO：</strong>${esc(pb.seo_action)}</div>
                        </div>
                      </div>`
                    )
                    .join("")}
                </div>`
              : ""
          }

          <div class="table-wrap" style="max-height:520px;overflow-y:auto;">
            <table class="data-table">
              <thead>
                <tr>
                  <th>商品 (SKU / 名称)</th>
                  <th class="num">12月销售额</th>
                  <th class="num">利润率</th>
                  <th class="num">贡献利润</th>
                  <th class="num">广告费</th>
                  <th class="num">转化率</th>
                  <th class="num">可售库存</th>
                  <th class="num">可售天数</th>
                  <th>近7日环比 / 策略</th>
                </tr>
              </thead>
              <tbody>
                ${
                  displayRows.length
                    ? displayRows
                        .map((r) => {
                          const pb = pbMap[r.strategy_code] || { label: "核心主力", badge_cls: "neutral", ads_action: "", ops_action: "" };
                          const dosHtml =
                            r.dos_days === null || r.dos_days === undefined
                              ? "—"
                              : r.dos_days === 0
                              ? `<span class="tag bad">0天 (断货)</span>`
                              : r.dos_days <= 45
                              ? `<span class="tag bad">${r.dos_days}天</span>`
                              : r.dos_days >= 365
                              ? `<span class="tag warn">&gt;365天</span>`
                              : `${r.dos_days}天`;
                          return `<tr>
                            <td style="min-width:230px;">
                              <div><span class="brand-pill ${r.brand === "DELLA" ? "della" : "belleze"}">${r.brand}</span> <span class="mono"><strong>${esc(r.sku)}</strong></span> ${r.is_new ? `<span class="tag ok">新品</span>` : ""}</div>
                              <div class="cell-trunc panel-sub" style="max-width:260px;" title="${esc(r.title)}">${esc(r.title)}</div>
                            </td>
                            <td class="num"><strong>${fmtUSD(r.mtd_sales, 0)}</strong><div class="panel-sub">${fmtInt(r.mtd_units)} 件</div></td>
                            <td class="num"><span class="tag ${r.profit_margin_pct < 0 ? "bad" : r.profit_margin_pct >= 12 ? "ok" : ""}">${fmtPct(r.profit_margin_pct, 1)}</span><div class="panel-sub">${esc(r.margin_basis)}</div></td>
                            <td class="num" style="color:${r.profit_usd < 0 ? "var(--critical)" : "var(--positive)"};"><strong>${fmtUSD(r.profit_usd, 0)}</strong></td>
                            <td class="num">${r.ad_spend > 0 ? `${fmtUSD(r.ad_spend, 0)}<div class="panel-sub">ROAS ${r.roas !== null ? fmtX(r.roas) : "—"}</div>` : "—"}</td>
                            <td class="num">${r.cvr_pct !== null ? fmtPct(r.cvr_pct, 2) : "—"}</td>
                            <td class="num">${r.available !== null ? fmtInt(r.available) : "—"}</td>
                            <td class="num">${dosHtml}</td>
                            <td style="min-width:165px;">
                              ${
                                m === "growth_top20" || m === "decline_top20"
                                  ? `<span class="delta ${r.wow_delta_usd >= 0 ? "up" : "down"}">${fmtSignedUSD(r.wow_delta_usd, 0)} (${r.wow_pct >= 0 ? "+" : ""}${r.wow_pct}%)</span>
                                     <div class="panel-sub">近7日 ${fmtUSD(r.wcur_sales, 0)} vs 前7日 ${fmtUSD(r.wpre_sales, 0)}</div>`
                                  : `<span class="tag ${pb.badge_cls}">${esc(pb.label)}</span>
                                     <div class="panel-sub" style="margin-top:2px;">广:${esc((pb.ads_action || "").split("（")[0])} · 运:${esc((pb.ops_action || "").split("（")[0])}</div>`
                              }
                            </td>
                          </tr>`;
                        })
                        .join("")
                    : `<tr><td colspan="9" class="empty-state">当前榜单或搜索条件下暂无匹配商品</td></tr>`
                }
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- 12月品类 P&L -->
      <div class="panel">
        <div class="panel-header"><h2 class="panel-title">12 月品类 P&amp;L 盈利结构（MSKU 成本表 Shopify 渠道 · 截至 12-29）</h2></div>
        <div class="panel-body">
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>品牌</th><th>品类</th><th class="num">账面净销</th><th class="num">净利润</th><th class="num">净利率</th><th class="num">件数</th></tr></thead>
              <tbody>
                ${catPnl
                  .map(
                    (c) => `<tr>
                      <td><span class="brand-pill ${c.brand === "DELLA" ? "della" : "belleze"}">${c.brand}</span></td>
                      <td><strong>${esc(c.category)}</strong></td>
                      <td class="num">${fmtUSD(c.net_sales, 0)}</td>
                      <td class="num" style="color:${c.profit < 0 ? "var(--critical)" : "var(--positive)"};"><strong>${fmtUSD(c.profit, 0)}</strong></td>
                      <td class="num"><span class="tag ${c.profit < 0 ? "bad" : c.profit_rate_pct >= 10 ? "ok" : ""}">${fmtPct(c.profit_rate_pct, 1)}</span></td>
                      <td class="num">${fmtInt(c.qty)}</td>
                    </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    $("prodRankBar")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-rm]");
      if (btn) { state.prodRankMode = btn.dataset.rm; renderProductsTab(); }
    });
    $("weeklyStratCards")?.addEventListener("click", (e) => {
      const card = e.target.closest("[data-ws]");
      if (card) {
        state.prodStrategyFilter = state.prodStrategyFilter === card.dataset.ws ? "ALL" : card.dataset.ws;
        renderProductsTab();
      }
    });
    $("prodSearchInp")?.addEventListener("input", (e) => {
      state.prodSearch = e.target.value;
      renderProductsTab();
      const inp = $("prodSearchInp");
      if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    });
    $("btnExportProdCsv")?.addEventListener("click", () => {
      const hdr = ["品牌", "SKU", "商品名称", "12月销售额", "利润率%", "贡献利润", "广告费", "转化率%", "库存", "可售天数", "近7日环比USD", "商品策略"];
      const csv = [hdr.join(",")];
      displayRows.forEach((r) => {
        const pb = pbMap[r.strategy_code] || {};
        csv.push([r.brand, r.sku, `"${String(r.title).replace(/"/g, '""')}"`, r.mtd_sales, r.profit_margin_pct, r.profit_usd, r.ad_spend, r.cvr_pct ?? "", r.available ?? "", r.dos_days ?? "", r.wow_delta_usd, pb.label || ""].join(","));
      });
      const blob = new Blob(["\uFEFF" + csv.join("\n")], { type: "text/csv;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `Product_Ranking_${m}_${state.brand}_2026-12-29.csv`;
      a.click();
      showToast(`已导出 ${displayRows.length} 条商品榜单 CSV`);
    });
  }

  // ---------- SCREEN 6: 增长质量与品牌健康度分析 (11 Metrics + 30d / 90d / YoY) ----------
  function renderGrowthTab() {
    if (state.brand === "DELLA" || state.brand === "BELLEZE") state.growthBrand = state.brand;
    const b = state.growthBrand;
    const bh = state.raw.brand_health_v4[b];
    const trend = bh.trend_13m || [];

    $("tab-growth").innerHTML = `
      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title"><span class="sec-num">06</span> 品牌健康度与增长质量分析 — ${b}（11 大核心指标）</h2>
            <div class="panel-sub">剥离短期广告冲量，从新客/CAC、自然搜索、品牌心智、私域 Email 与 AI Referral 评估品牌长期内生增长能力</div>
          </div>
          <div class="mini-seg" id="growthBrandSeg">
            <button class="mini-seg-btn ${b === "DELLA" ? "active" : ""}" data-gb="DELLA">DELLA 健康度</button>
            <button class="mini-seg-btn ${b === "BELLEZE" ? "active" : ""}" data-gb="BELLEZE">BELLEZE 健康度</button>
          </div>
        </div>
        <div class="panel-body">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>品牌健康度指标</th>
                  <th>管理关注问题</th>
                  <th class="num">近 30 天 (12月 MTD)</th>
                  <th class="num">近 90 天 (Q4 累计)</th>
                  <th class="num">去年同期 (2025-12)</th>
                  <th class="num">同比变化</th>
                  <th>口径与说明</th>
                </tr>
              </thead>
              <tbody>
                ${bh.metrics_11
                  .map(
                    (m) => `<tr>
                      <td><strong>${esc(m.name)}</strong></td>
                      <td class="panel-sub">${esc(m.question)}</td>
                      <td class="num"><strong>${esc(m.v30)}</strong></td>
                      <td class="num">${esc(m.v90)}</td>
                      <td class="num">${esc(m.vyoy)}</td>
                      <td class="num">${deltaBadge(m.yoy_pct, { type: m.delta_unit || "pct", invertGood: Boolean(m.invert_good), digits: 1 })}</td>
                      <td class="panel-sub">${esc(m.note)}</td>
                    </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
          <div class="disclaimer-note">
            🧭 <strong>低频耐用品复购与跨品类标准说明</strong>：DELLA（Mini Split 空调）12 月老客复购率达 <strong>29.9%</strong>，核心驱动来自铜管/支架/遥控器配件复购与多房间二期加装；BELLEZE（大型家具）复购率 <strong>8.4%</strong>，建议重点追踪餐边柜→电视柜→书架的<strong>跨品类配套复购</strong>与 Email 会员复购率。
          </div>
        </div>
      </div>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">13 个月新客数、复购率与新客 CAC 长期走势（2025-12 ~ 2026-12）</h2>
              <div class="panel-sub">监测获客成本是否逐季走高以及老客留存能力</div>
            </div>
          </div>
          <div class="panel-body"><div id="chartGrowthCac" class="chart-box"></div></div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">13 个月非付费流量占比与 Email 私域销售贡献趋势</h2>
              <div class="panel-sub">非付费流量 = (Direct + Organic) ÷ 总会话；越高说明品牌摆脱付费广告依赖越健康</div>
            </div>
          </div>
          <div class="panel-body"><div id="chartGrowthOwned" class="chart-box"></div></div>
        </div>
      </div>
    `;

    $("growthBrandSeg")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-gb]");
      if (btn) { state.growthBrand = btn.dataset.gb; renderGrowthTab(); }
    });

    const pal = palette();
    const months = trend.map((x) => x.month);
    mountChart("chartGrowthCac", {
      tooltip: { trigger: "axis" },
      legend: { data: ["新客数 (人)", "新客 CAC ($)", "复购率 (%)"], textStyle: { color: pal.text }, bottom: 0 },
      grid: { left: 50, right: 50, top: 24, bottom: 38 },
      xAxis: { type: "category", data: months, axisLabel: { color: pal.text } },
      yAxis: [
        { type: "value", name: "人数/CAC", axisLabel: { color: pal.text }, splitLine: { lineStyle: { color: pal.grid } } },
        { type: "value", name: "复购%", axisLabel: { color: pal.text, formatter: "{value}%" }, splitLine: { show: false } },
      ],
      series: [
        { name: "新客数 (人)", type: "bar", data: trend.map((x) => x.new_customers), itemStyle: { color: pal.cobalt, borderRadius: [3, 3, 0, 0] } },
        { name: "新客 CAC ($)", type: "line", smooth: true, data: trend.map((x) => x.new_cac), itemStyle: { color: pal.red }, lineStyle: { width: 2.2 } },
        { name: "复购率 (%)", type: "line", yAxisIndex: 1, smooth: true, data: trend.map((x) => x.repurchase_rate_pct), itemStyle: { color: pal.green }, lineStyle: { width: 2.2, type: "dashed" } },
      ],
    });

    mountChart("chartGrowthOwned", {
      tooltip: { trigger: "axis" },
      legend: { data: ["Email 归因销售 ($)", "非付费流量占比 (%)"], textStyle: { color: pal.text }, bottom: 0 },
      grid: { left: 56, right: 48, top: 24, bottom: 38 },
      xAxis: { type: "category", data: months, axisLabel: { color: pal.text } },
      yAxis: [
        { type: "value", axisLabel: { color: pal.text, formatter: (v) => (v >= 1000 ? (v / 1000).toFixed(0) + "k" : v) }, splitLine: { lineStyle: { color: pal.grid } } },
        { type: "value", axisLabel: { color: pal.text, formatter: "{value}%" }, splitLine: { show: false } },
      ],
      series: [
        { name: "Email 归因销售 ($)", type: "bar", data: trend.map((x) => Math.round(x.email_sales || 0)), itemStyle: { color: pal.violet, borderRadius: [3, 3, 0, 0] } },
        { name: "非付费流量占比 (%)", type: "line", yAxisIndex: 1, smooth: true, data: trend.map((x) => x.non_paid_traffic_pct), itemStyle: { color: pal.teal }, lineStyle: { width: 2.5 } },
      ],
    });
  }

  // ---------- TAB 7: DELLA 用户选型行为看板 (Preserved from v3) ----------
  function renderSelectionTab() {
    const ds = state.raw.della_selection;
    if (!ds) {
      $("tab-selection").innerHTML = `<div class="panel"><div class="empty-state">暂无 DELLA 选型行为数据</div></div>`;
      return;
    }
    const s = ds.summary || {};
    const topicMap = { diy_install: "DIY 安装可行性", sizing: "BTU / 面积选型", line_set: "管线长度与配套", voltage: "115V/230V 电压" };
    const topicStr = Object.entries(ds.presale_topic_totals || {}).map(([k, val]) => `${topicMap[k] || k}(${val})`).join(" · ") || "DIY安装 / 选型 / Line Set";

    $("tab-selection").innerHTML = `
      <div class="kpi-grid-4">
        <div class="kpi-card">
          <div class="kpi-label"><span>12 月站内选型总搜索</span><span class="tag ${s.no_result_rate_pct >= 5 ? "warn" : "ok"}">搜空率 ${fmtPct(s.no_result_rate_pct, 2)}</span></div>
          <div class="kpi-value">${fmtInt(s.site_searches)} 次</div>
          <div class="kpi-sub">有结果 ${fmtInt(s.site_searches - s.no_result_searches)} · 无结果流失 <strong>${fmtInt(s.no_result_searches)} 次</strong></div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label"><span>全站落地页会话与跳出率</span><span class="tag">加购 ${fmtInt(s.landing_atc)}</span></div>
          <div class="kpi-value">${fmtInt(s.landing_sessions)}</div>
          <div class="kpi-sub">平均跳出率 <strong>${fmtPct(s.landing_bounce_pct, 1)}</strong> · 落地页成交 ${fmtInt(s.landing_purchases)} 笔</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label"><span>安装指南视频互动</span><span class="tag bad">完播率 ${fmtPct(s.install_completion_rate_pct, 1)}</span></div>
          <div class="kpi-value">${fmtInt(s.install_video_starts)} 播放</div>
          <div class="kpi-sub">安装页浏览 ${fmtInt(s.install_page_views)} · 完整看完仅 ${fmtInt(s.install_video_completions)} 次</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label"><span>售前/售后咨询聚焦主题</span><span class="tag warn">Willdesk/Zendesk</span></div>
          <div class="kpi-value">${fmtInt(s.presale_questions)} / ${fmtInt(s.postsale_cases)}</div>
          <div class="kpi-sub">高频痛点：${esc(topicStr)}</div>
        </div>
      </div>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-header"><div><h2 class="panel-title">DELLA 用户 BTU 冷量段成交结构（12月 Top 80 SKU）</h2><div class="panel-sub">指导首屏 BTU 计算器与选型推荐顺序</div></div></div>
          <div class="panel-body">
            <div id="chartDellaBtu" class="chart-box-sm" style="margin-bottom:10px;"></div>
            <div class="table-wrap"><table class="data-table"><thead><tr><th>BTU 冷量段</th><th class="num">净销售额</th><th class="num">销量(件)</th><th class="num">均价</th></tr></thead><tbody>${(ds.btu_distribution || []).map((b) => `<tr><td><strong>${esc(b.bucket)}</strong></td><td class="num"><strong>${fmtUSD(b.sales, 0)}</strong></td><td class="num">${fmtInt(b.units)}</td><td class="num">${fmtUSD(b.aov, 0)}</td></tr>`).join("")}</tbody></table></div>
          </div>
        </div>
        <div class="panel">
          <div class="panel-header"><div><h2 class="panel-title">单联 vs 多联 (Zone 架构) 选型成交结构</h2><div class="panel-sub">多联机贡献 16.1% 高净利率，单联机仅 1.8%——选型引导是利润核心杠杆</div></div></div>
          <div class="panel-body">
            <div id="chartDellaZone" class="chart-box-sm" style="margin-bottom:10px;"></div>
            <div class="table-wrap"><table class="data-table"><thead><tr><th>Zone 架构</th><th class="num">净销售额</th><th class="num">销量(件)</th><th class="num">均价</th></tr></thead><tbody>${(ds.zone_distribution || []).map((z) => `<tr><td><strong>${esc(z.zone)}</strong></td><td class="num"><strong>${fmtUSD(z.sales, 0)}</strong></td><td class="num">${fmtInt(z.units)}</td><td class="num">${fmtUSD(z.aov, 0)}</td></tr>`).join("")}</tbody></table></div>
          </div>
        </div>
      </div>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-header"><div><h2 class="panel-title">DELLA 站内热门选型搜索词 Top 25</h2><div class="panel-sub">高频搜 custom systems / line set / remote / ceiling cassette</div></div></div>
          <div class="panel-body"><div class="table-wrap" style="max-height:340px;overflow-y:auto;"><table class="data-table"><thead><tr><th>搜索词</th><th>意图分类</th><th class="num">搜索次数</th></tr></thead><tbody>${(ds.top_searches || []).slice(0, 25).map((r) => `<tr><td class="mono"><strong>${esc(r.query)}</strong></td><td><span class="tag">${esc(r.intent)}</span></td><td class="num"><strong>${fmtInt(r.searches)}</strong></td></tr>`).join("")}</tbody></table></div></div>
        </div>
        <div class="panel">
          <div class="panel-header"><div><h2 class="panel-title">站内无结果搜索词（搜空挽回清单 · 139 次流失）</h2><div class="panel-sub">高毛利配件码（46%净利率）与军警/教师身份折扣词（已有落地页但搜不到）</div></div></div>
          <div class="panel-body"><div class="table-wrap" style="max-height:340px;overflow-y:auto;"><table class="data-table"><thead><tr><th>搜空词</th><th>意图</th><th class="num">次数</th><th>优先修复动作</th></tr></thead><tbody>${(ds.no_result_searches || []).slice(0, 20).map((r) => `<tr><td class="mono"><strong>${esc(r.query)}</strong></td><td><span class="tag warn">${esc(r.intent)}</span></td><td class="num"><span class="tag bad">${fmtInt(r.searches)}</span></td><td class="panel-sub">${esc(r.action)}</td></tr>`).join("")}</tbody></table></div></div>
        </div>
      </div>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-header"><div><h2 class="panel-title">高流量选型落地页转化与跳出诊断</h2><div class="panel-sub">55K Five-Zone 吸顶机（3,036 会话 1 单）与泳池热泵集合页（2,841 会话 0 单）</div></div></div>
          <div class="panel-body"><div class="table-wrap" style="max-height:340px;overflow-y:auto;"><table class="data-table"><thead><tr><th>页面路径</th><th class="num">会话</th><th class="num">跳出率</th><th class="num">加购</th><th class="num">购买</th><th class="num">CVR</th></tr></thead><tbody>${(ds.landing_pages || []).slice(0, 18).map((p) => `<tr class="${p.sessions >= 1000 && p.cvr_pct < 0.2 ? "row-highlight" : ""}"><td class="cell-trunc mono" style="max-width:240px;" title="${esc(p.path)}">${esc(p.path)}</td><td class="num"><strong>${fmtInt(p.sessions)}</strong></td><td class="num">${fmtPct(p.bounce_rate_pct, 1)}</td><td class="num">${fmtInt(p.atc_events)}</td><td class="num">${fmtInt(p.purchases)}</td><td class="num"><span class="tag ${p.sessions >= 1000 && p.cvr_pct < 0.2 ? "bad" : p.cvr_pct >= 0.8 ? "ok" : ""}">${fmtPct(p.cvr_pct, 2)}</span></td></tr>`).join("")}</tbody></table></div></div>
        </div>
        <div class="panel">
          <div class="panel-header">
            <div><h2 class="panel-title">产品与安装视频互动 &amp; 站外选型意图词</h2><div class="panel-sub">支持切换查看安装视频完播率或 Google 非品牌选型搜索词</div></div>
            <div class="mini-seg" id="selSubToggle">
              <button class="mini-seg-btn ${state.selSubTab !== "gsc" ? "active" : ""}" data-sub="video">安装与产品视频 (${(ds.video_engagement || []).length})</button>
              <button class="mini-seg-btn ${state.selSubTab === "gsc" ? "active" : ""}" data-sub="gsc">站外选型词 (${(ds.gsc_sizing_queries || []).length})</button>
            </div>
          </div>
          <div class="panel-body">
            <div class="table-wrap" style="max-height:340px;overflow-y:auto;">
              ${
                state.selSubTab === "gsc"
                  ? `<table class="data-table"><thead><tr><th>Google 搜索选型词</th><th>意图</th><th class="num">点击</th><th class="num">曝光</th><th class="num">均位</th></tr></thead><tbody>${(ds.gsc_sizing_queries || []).map((g) => `<tr><td class="mono"><strong>${esc(g.query)}</strong></td><td><span class="tag">${esc(g.intent)}</span></td><td class="num"><strong>${fmtInt(g.clicks)}</strong></td><td class="num">${fmtInt(g.impressions)}</td><td class="num">#${g.position}</td></tr>`).join("")}</tbody></table>`
                  : `<table class="data-table"><thead><tr><th>视频标题 / 页面</th><th>类型</th><th class="num">播放</th><th class="num">进度</th><th class="num">浏览</th></tr></thead><tbody>${(ds.video_engagement || []).slice(0, 15).map((v) => `<tr><td><div class="cell-trunc" style="max-width:250px;"><strong>${esc(v.title)}</strong></div><div class="cell-trunc mono panel-sub" style="max-width:250px;">${esc(v.path)}</div></td><td><span class="tag ${v.is_install ? "warn" : ""}">${v.is_install ? "安装教程" : "产品卖点"}</span></td><td class="num"><strong>${fmtInt(v.starts)}</strong></td><td class="num">${fmtInt(v.progress)}</td><td class="num">${fmtInt(v.views)}</td></tr>`).join("")}</tbody></table>`
              }
            </div>
          </div>
        </div>
      </div>
    `;

    $("selSubToggle")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-sub]");
      if (btn) { state.selSubTab = btn.dataset.sub; renderSelectionTab(); }
    });

    const pal = palette();
    const btu = ds.btu_distribution || [];
    mountChart("chartDellaBtu", {
      tooltip: { trigger: "axis" },
      grid: { left: 54, right: 20, top: 18, bottom: 52 },
      xAxis: { type: "category", data: btu.map((b) => b.bucket.split(" ")[0]), axisLabel: { color: pal.text, rotate: 18 } },
      yAxis: { type: "value", axisLabel: { color: pal.text, formatter: (val) => (val >= 1000 ? (val / 1000).toFixed(0) + "k" : val) }, splitLine: { lineStyle: { color: pal.grid } } },
      series: [{ name: "净销售额 ($)", type: "bar", data: btu.map((b) => Number(b.sales.toFixed(0))), itemStyle: { color: pal.cobalt, borderRadius: [4, 4, 0, 0] }, barMaxWidth: 32 }],
    });
    const zones = ds.zone_distribution || [];
    mountChart("chartDellaZone", {
      tooltip: { trigger: "item", formatter: "{b}: ${c} ({d}%)" },
      legend: { bottom: 0, textStyle: { color: pal.text, fontSize: 11 } },
      series: [{ type: "pie", radius: ["42%", "70%"], center: ["50%", "42%"], label: { color: pal.text, formatter: "{b}\n{d}%" }, data: zones.map((z) => ({ name: z.zone.split(" ")[0], value: Number(z.sales.toFixed(0)) })), color: [pal.cobalt, pal.green, pal.violet, pal.amber, pal.teal, pal.red] }],
    });
  }

  // ---------- TAB 8: 团队跟进事项 & 优化项目五问经验库 ----------
  function getAllProjects() {
    const seeded = state.raw?.optimization_tracker?.seeded_projects || [];
    const overrides = state.customProjects.overrides || {};
    const added = state.customProjects.added || [];
    const deleted = new Set(state.customProjects.deleted || []);
    return [...added, ...seeded.filter((p) => !deleted.has(p.id)).map((p) => (overrides[p.id] ? { ...p, ...overrides[p.id] } : p))];
  }

  function renderTrackerTab() {
    const allProjs = getAllProjects();
    const promos = state.raw?.optimization_tracker?.promo_ledger || [];
    const brandProjs = allProjs.filter((p) => state.brand === "ALL" || p.brand === state.brand);
    const filtered = brandProjs.filter((p) => {
      if (state.trackerRoleFilter !== "ALL" && p.role !== state.trackerRoleFilter) return false;
      if (state.trackerStatusFilter !== "ALL" && p.status !== state.trackerStatusFilter) return false;
      return true;
    });
    const statusOpts = ["待验证", "观察中", "有效", "无效/回滚"];

    $("tab-tracker").innerHTML = `
      <!-- Synced Team Follow-up Tickets from Screen 4 -->
      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">📋 团队异常跟进清单（与第四屏预警中心实时同步 · ${state.followups.length} 项）</h2>
            <div class="panel-sub">在异常预警中心点击「+ 加入跟进事项」会自动进入此列表，完成后可直接沉淀为下方优化项目经验</div>
          </div>
          <button class="btn btn-sm" data-jump-alerts="1">去第四屏挑选异常 →</button>
        </div>
        <div class="panel-body">
          ${
            state.followups.length
              ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>级别</th><th>品牌</th><th>跟进事项</th><th>预估影响</th><th>负责人</th><th>状态</th><th class="num">操作</th></tr></thead><tbody>${state.followups
                  .map(
                    (f) => `<tr>
                      <td><span class="tag ${f.priority.toLowerCase()}">${f.priority}</span></td>
                      <td><span class="brand-pill ${f.brand === "DELLA" ? "della" : "belleze"}">${f.brand}</span></td>
                      <td><strong>${esc(f.title)}</strong></td>
                      <td style="color:var(--critical);font-weight:650;">${esc(f.impact_label)}</td>
                      <td>${esc(f.owner)}</td>
                      <td><select class="status-select ${f.status === "已完成" ? "st-done" : "st-doing"}" data-fu-st="${esc(f.id)}">${["待跟进", "处理中", "已完成"].map((o) => `<option value="${o}" ${f.status === o ? "selected" : ""}>${o}</option>`).join("")}</select></td>
                      <td class="num"><button class="btn btn-ghost btn-sm" data-fu-del="${esc(f.id)}">移除</button></td>
                    </tr>`
                  )
                  .join("")}</tbody></table></div>`
              : `<div class="empty-state" style="padding:16px;">暂无异常跟进事项，可在「04 异常预警中心」一键添加。</div>`
          }
        </div>
      </div>

      <!-- 5-Question Brand Optimization Playbook -->
      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">📚 团队优化项目与效果追踪看板（品牌优化经验库）</h2>
            <div class="panel-sub">不仅看结果波动，更追踪团队动作与验证结果；点击任意行展开「防误判四要素 + 复盘五问」</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-primary btn-sm" id="btnAddProject">+ 录入优化项目（复盘五问）</button>
            <button class="btn btn-sm" id="btnExportPlaybook">导出经验库 (JSON)</button>
            <label class="btn btn-sm" style="cursor:pointer;">导入经验库<input type="file" id="inpImportPlaybook" accept=".json" style="display:none;" /></label>
          </div>
        </div>
        <div class="panel-body">
          <div class="toolbar-row">
            <div class="pill-group" id="trackerRolePills">
              ${["ALL", "广告", "运营", "SEO"].map((r) => `<button class="filter-pill ${state.trackerRoleFilter === r ? "active" : ""}" data-role="${r}">${r === "ALL" ? "全部岗位" : r}</button>`).join("")}
            </div>
            <div class="pill-group" id="trackerStatusPills">
              ${["ALL", "有效", "观察中", "待验证", "无效/回滚"].map((s) => `<button class="filter-pill ${state.trackerStatusFilter === s ? "active" : ""}" data-st="${s}">${s === "ALL" ? "全部状态" : s}</button>`).join("")}
            </div>
          </div>

          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>负责人</th><th>品牌</th><th>优化项目（点击展开五问）</th><th>优化前</th><th>优化后</th><th>效果</th><th>状态</th><th class="num">复盘</th></tr></thead>
              <tbody>
                ${filtered
                  .map((p) => {
                    const isExp = Boolean(state.expandedProjects[p.id]);
                    const impCls = p.impact_dir === "up" ? "ok" : p.impact_dir === "down" ? "bad" : p.impact_dir === "warn" ? "warn" : "neutral";
                    return `
                      <tr data-proj-toggle="${esc(p.id)}" style="cursor:pointer;">
                        <td><strong>${esc(p.owner)}</strong><div><span class="tag">${esc(p.role)}</span></div></td>
                        <td><span class="brand-pill ${p.brand === "DELLA" ? "della" : "belleze"}">${esc(p.brand)}</span></td>
                        <td><strong>${esc(p.project)}</strong><div class="panel-sub">周期：${esc(p.test_window)}</div></td>
                        <td class="mono" style="font-size:12px;">${esc(p.before_metric)}</td>
                        <td class="mono" style="font-size:12px;"><strong>${esc(p.after_metric)}</strong></td>
                        <td><span class="tag ${impCls}">${esc(p.impact)}</span></td>
                        <td onclick="event.stopPropagation();">
                          <select class="status-select ${p.status === "有效" ? "st-done" : p.status === "观察中" ? "st-doing" : "st-todo"}" data-proj-status="${esc(p.id)}">
                            ${statusOpts.map((opt) => `<option value="${opt}" ${p.status === opt ? "selected" : ""}>${opt}</option>`).join("")}
                          </select>
                        </td>
                        <td class="num"><button type="button" class="btn btn-ghost btn-sm">${isExp ? "收起 ▴" : "五问 ▾"}</button></td>
                      </tr>
                      ${
                        isExp
                          ? `<tr class="alert-expand-row">
                              <td colspan="8">
                                <div class="five-q-meta">
                                  <div class="meta-chip-box"><div class="kv-label">📅 测试周期</div><div><strong>${esc(p.test_window)}</strong></div></div>
                                  <div class="meta-chip-box"><div class="kv-label">📊 样本量</div><div>${esc(p.sample_size)}</div></div>
                                  <div class="meta-chip-box"><div class="kv-label">⚖️ 对照组设定</div><div>${esc(p.control_group)}</div></div>
                                  <div class="meta-chip-box"><div class="kv-label">🏷️ 同期促销变化</div><div>${esc(p.promo_context)}</div></div>
                                </div>
                                <div class="five-q-grid">
                                  <div class="q-card"><div class="q-card-title">1. 你发现了什么问题？</div><div>${esc(p.q1_problem)}</div></div>
                                  <div class="q-card"><div class="q-card-title">2. 这个问题影响了多少业务？</div><div>${esc(p.q2_impact)}</div></div>
                                  <div class="q-card"><div class="q-card-title">3. 你采取了什么措施？</div><div>${esc(p.q3_action)}</div></div>
                                  <div class="q-card"><div class="q-card-title">4. 你预期改善多少？</div><div>${esc(p.q4_expected)}</div></div>
                                  <div class="q-card q-result"><div class="q-card-title">5. 最终验证结果如何？</div><div>${esc(p.q5_result)}</div></div>
                                </div>
                                <div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px;">
                                  <span class="panel-sub">审计溯源：${esc(p.mcp_source || "团队录入")}</span>
                                  <div style="display:flex;gap:8px;">
                                    <button type="button" class="btn btn-sm" data-proj-edit="${esc(p.id)}">编辑五问</button>
                                    ${p.is_custom ? `<button type="button" class="btn btn-sm" data-proj-del="${esc(p.id)}">删除</button>` : ""}
                                  </div>
                                </div>
                              </td>
                            </tr>`
                          : ""
                      }`;
                  })
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-header"><h2 class="panel-title">12 月同期促销与站内大事件台账（实验防误判参考 · ${promos.length} 条）</h2></div>
        <div class="panel-body">
          <div class="table-wrap" style="max-height:240px;overflow-y:auto;">
            <table class="data-table"><thead><tr><th>日期</th><th>类型</th><th>渠道</th><th>活动名称</th><th>状态</th></tr></thead><tbody>${promos.map((ev) => `<tr><td class="mono"><strong>${esc(ev.date)}</strong></td><td><span class="tag">${esc(ev.category)}</span></td><td>${esc(ev.channel)}</td><td>${esc(ev.title)}</td><td><span class="tag ok">${esc(ev.status)}</span></td></tr>`).join("")}</tbody></table>
          </div>
        </div>
      </div>
    `;

    document.querySelectorAll("[data-jump-alerts]").forEach((b) => b.addEventListener("click", () => switchTab("alerts")));
    document.querySelectorAll("[data-fu-st]").forEach((sel) => {
      sel.addEventListener("change", () => {
        const it = state.followups.find((x) => x.id === sel.dataset.fuSt);
        if (it) { it.status = sel.value; saveFollowups(); renderTrackerTab(); }
      });
    });
    document.querySelectorAll("[data-fu-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.followups = state.followups.filter((x) => x.id !== btn.dataset.fuDel);
        saveFollowups(); renderHeaderMeta(); renderTrackerTab();
      });
    });
    $("btnAddProject")?.addEventListener("click", () => openProjectDrawer(null));
    $("trackerRolePills")?.addEventListener("click", (e) => { const b = e.target.closest("[data-role]"); if (b) { state.trackerRoleFilter = b.dataset.role; renderTrackerTab(); } });
    $("trackerStatusPills")?.addEventListener("click", (e) => { const b = e.target.closest("[data-st]"); if (b) { state.trackerStatusFilter = b.dataset.st; renderTrackerTab(); } });
    document.querySelectorAll("[data-proj-toggle]").forEach((tr) => tr.addEventListener("click", () => { state.expandedProjects[tr.dataset.projToggle] = !state.expandedProjects[tr.dataset.projToggle]; renderTrackerTab(); }));
    document.querySelectorAll("[data-proj-status]").forEach((sel) => {
      sel.addEventListener("change", () => {
        const id = sel.dataset.projStatus;
        const added = state.customProjects.added || [];
        const idx = added.findIndex((x) => x.id === id);
        if (idx >= 0) added[idx].status = sel.value;
        else { state.customProjects.overrides = state.customProjects.overrides || {}; state.customProjects.overrides[id] = { ...(state.customProjects.overrides[id] || {}), status: sel.value }; }
        saveProjectsStore(); renderTrackerTab(); showToast(`状态已更新为「${sel.value}」`);
      });
    });
    document.querySelectorAll("[data-proj-edit]").forEach((btn) => btn.addEventListener("click", () => { const f = getAllProjects().find((x) => x.id === btn.dataset.projEdit); if (f) openProjectDrawer(f); }));
    document.querySelectorAll("[data-proj-del]").forEach((btn) => btn.addEventListener("click", () => { state.customProjects.added = (state.customProjects.added || []).filter((x) => x.id !== btn.dataset.projDel); saveProjectsStore(); renderHeaderMeta(); renderTrackerTab(); }));
    $("btnExportPlaybook")?.addEventListener("click", () => {
      const blob = new Blob([JSON.stringify({ exported_at: new Date().toISOString(), projects: getAllProjects(), followups: state.followups }, null, 2)], { type: "application/json;charset=utf-8" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "Brand_Optimization_Playbook_v4.json"; a.click();
      showToast("品牌优化经验库 JSON 已导出");
    });
    $("inpImportPlaybook")?.addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result);
          const list = Array.isArray(parsed) ? parsed : parsed.projects;
          if (!Array.isArray(list)) throw new Error("bad");
          const seededIds = new Set((state.raw?.optimization_tracker?.seeded_projects || []).map((x) => x.id));
          state.customProjects.added = list.filter((x) => !seededIds.has(x.id)).map((x) => ({ ...x, is_custom: true }));
          state.customProjects.overrides = {};
          list.filter((x) => seededIds.has(x.id)).forEach((x) => { state.customProjects.overrides[x.id] = x; });
          saveProjectsStore(); renderHeaderMeta(); renderTrackerTab(); showToast(`成功导入 ${list.length} 条经验库项目`);
        } catch { showToast("导入失败：请上传标准 JSON 文件"); }
      };
      reader.readAsText(file);
    });
  }

  // ---------- Drawers (Target Editor, 5-Question Project Editor, Source Health) ----------
  const TARGET_FIELDS = [
    ["net_sales", "月度净销售额目标 ($)"],
    ["contrib_profit", "月度利润目标 ($)"],
    ["ad_spend", "月度广告预算 ($)"],
    ["contrib_margin_pct", "目标利润率 (%)"],
    ["mer", "目标全站 MER (x)"],
    ["orders", "月度订单量目标"],
  ];

  function openTargetsDrawer() {
    $("targetsDrawer").classList.remove("hidden");
    const dt = getBrandTargets("DELLA"), bt = getBrandTargets("BELLEZE");
    const renderFields = (prefix, obj) =>
      TARGET_FIELDS.map(([k, lbl]) => `<div class="form-group"><label>${lbl}</label><input class="input" type="number" step="any" data-tbrand="${prefix}" data-tkey="${k}" value="${obj[k] ?? ""}" /></div>`).join("");
    $("dellaTargetFields").innerHTML = renderFields("DELLA", dt);
    $("bellezeTargetFields").innerHTML = renderFields("BELLEZE", bt);
  }

  function openProjectDrawer(proj) {
    $("projectDrawer").classList.remove("hidden");
    $("projectDrawerTitle").textContent = proj ? "编辑优化项目与复盘五问" : "录入新优化项目（复盘五问）";
    $("pfId").value = proj ? proj.id : "";
    $("pfBrand").value = proj ? proj.brand : state.brand === "BELLEZE" ? "BELLEZE" : "DELLA";
    $("pfRole").value = proj ? proj.role : "广告";
    $("pfOwner").value = proj ? proj.owner : "";
    $("pfStatus").value = proj ? proj.status : "待验证";
    $("pfProject").value = proj ? proj.project : "";
    $("pfBefore").value = proj ? proj.before_metric : "";
    $("pfAfter").value = proj ? proj.after_metric : "";
    $("pfImpact").value = proj ? proj.impact : "";
    $("pfWindow").value = proj ? proj.test_window : "";
    $("pfSample").value = proj ? proj.sample_size : "";
    $("pfControl").value = proj ? proj.control_group : "";
    $("pfPromo").value = proj ? proj.promo_context : "";
    $("pfQ1").value = proj ? proj.q1_problem : "";
    $("pfQ2").value = proj ? proj.q2_impact : "";
    $("pfQ3").value = proj ? proj.q3_action : "";
    $("pfQ4").value = proj ? proj.q4_expected : "";
    $("pfQ5").value = proj ? proj.q5_result : "";
  }

  function openSettingsDrawer() {
    $("settingsDrawer").classList.remove("hidden");
    const dpD = state.raw.dual_profit.DELLA, dpB = state.raw.dual_profit.BELLEZE;
    $("methodologyBox").innerHTML = `
      <p style="margin:0 0 8px;"><strong>第一套：实时预估利润（用于当日经营决策）</strong><br/>按所选美西时间区间内 Shopify 净销售额 × 广告前贡献利润率 − 当期全渠道实花广告费计算。DELLA 基准 26.77%（12-29 SKU加权 ${dpD.d29_sku_weighted_pre_ad_pct}%，保本 MER 3.74x，策略红线 ≤17%）；BELLEZE 基准 30.14%（12-29 SKU加权 ${dpB.d29_sku_weighted_pre_ad_pct}%，保本 MER 3.32x，策略红线 ≤21%）。</p>
      <p style="margin:0;"><strong>第二套：实际核算利润（用于月度复盘与绩效考核）</strong><br/>直接读取公司财务 MSKU 成本表 Shopify 渠道（${esc(dpD.actual_cutoff)}）：DELLA 实算净利 <strong>${fmtUSD(dpD.actual_booked_profit, 2)} (${dpD.actual_booked_rate_pct}%)</strong>，BELLEZE 实算净利 <strong>${fmtUSD(dpB.actual_booked_profit, 2)} (${dpB.actual_booked_rate_pct}%)</strong>。两套口径并列展示偏差，持续校准预估模型。</p>
    `;
    $("sourceHealthGrid").innerHTML = (state.raw.source_health || [])
      .map((s) => `<div class="watermark-item"><div style="display:flex;justify-content:space-between;gap:6px;"><strong>${esc(s.label)}</strong><span class="tag ${s.status === "ok" ? "ok" : "warn"}">${esc(s.watermark)}</span></div><div class="panel-sub" style="margin-top:3px;">${esc(s.note)}</div></div>`)
      .join("");
  }

  function exportMarkdownBrief() {
    const range = resolveDateRange();
    const db = getBrandPeriodBundle("DELLA", range).cur;
    const bb = getBrandPeriodBundle("BELLEZE", range).cur;
    const dpD = state.raw.dual_profit.DELLA, dpB = state.raw.dual_profit.BELLEZE;
    const lines = [
      `# DELLA & BELLEZE 独立站高管经营简报 (${range.label})`,
      `- 数据快照：${state.raw.meta.observed_at_pacific} PT`,
      `- 策略与广告红线：DELLA 规模增长·稳利润 (≤17%) | BELLEZE 扩大规模 (≤21%)`,
      "",
      "## 1. 核心经营指标",
      `| 指标 | DELLA | BELLEZE | 合计 |`,
      `|---|---:|---:|---:|`,
      `| 净销售额 | ${fmtUSD(db.net_sales, 2)} | ${fmtUSD(bb.net_sales, 2)} | ${fmtUSD(db.net_sales + bb.net_sales, 2)} |`,
      `| 退货调整 | ${fmtSignedUSD(db.returns, 2)} | ${fmtSignedUSD(bb.returns, 2)} | ${fmtSignedUSD(db.returns + bb.returns, 2)} |`,
      `| 广告总花费 | ${fmtUSD(db.ad_spend, 2)} | ${fmtUSD(bb.ad_spend, 2)} | ${fmtUSD(db.ad_spend + bb.ad_spend, 2)} |`,
      `| 全站 MER (净销/退货前) | ${fmtX(db.mer_net)} / ${fmtX(db.mer_pre_ret)} | ${fmtX(bb.mer_net)} / ${fmtX(bb.mer_pre_ret)} | — |`,
      `| 财务实算利润 (MSKU至12-29) | ${fmtUSD(dpD.actual_booked_profit, 0)} (${dpD.actual_booked_rate_pct}%) | ${fmtUSD(dpB.actual_booked_profit, 0)} (${dpB.actual_booked_rate_pct}%) | ${fmtUSD(dpD.actual_booked_profit + dpB.actual_booked_profit, 0)} |`,
      "",
      "## 2. 按影响金额排序 TOP 5 异常",
      ...state.raw.anomalies_v4.slice(0, 5).map((a) => `- **[${a.priority}][${a.brand}][${a.impact_label}]** ${a.title}（跟进：${a.owners}）`),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `Executive_Brief_${range.preset}_2026-12-30.md`; a.click();
    showToast("高管 Markdown 简报已导出");
  }

  // ---------- Tab & Date Switching ----------
  function switchTab(tabId) {
    state.activeTab = tabId;
    document.querySelectorAll(".nav-tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tabId));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${tabId}`));
    renderCurrentTab();
  }

  function setDatePreset(preset) {
    state.preset = preset;
    document.querySelectorAll("#datePresetBar .date-pill").forEach((b) => b.classList.toggle("active", b.dataset.preset === preset));
    $("customDateWrap").classList.toggle("hidden", preset !== "custom");
    // Sync channel window when matching
    if (preset === "yesterday") state.chWindow = "d29";
    else if (preset === "last7") state.chWindow = "7d";
    else if (preset === "last14") state.chWindow = "14d";
    else if (preset === "mtd") state.chWindow = "mtd";
    else if (preset === "lastmonth") state.chWindow = "nov";
    renderHeaderMeta();
    renderCurrentTab();
  }

  function renderCurrentTab() {
    disposeCharts();
    if (state.activeTab === "overview") renderOverview();
    else if (state.activeTab === "targets") renderTargetsTab();
    else if (state.activeTab === "channels") renderChannelsTab();
    else if (state.activeTab === "alerts") renderAlertsTab();
    else if (state.activeTab === "products") renderProductsTab();
    else if (state.activeTab === "growth") renderGrowthTab();
    else if (state.activeTab === "selection") renderSelectionTab();
    else if (state.activeTab === "tracker") renderTrackerTab();
  }

  // ---------- Boot & Event Wiring ----------
  let encryptedBundleCache = null;
  async function loadEncryptedBundle() {
    if (encryptedBundleCache) return encryptedBundleCache;
    const res = await fetch(STATIC_CFG.dataFile + "?v=" + encodeURIComponent(STATIC_CFG.buildId || "v4"));
    if (!res.ok) throw new Error("无法加载加密数据包 (" + res.status + ")");
    encryptedBundleCache = await res.json();
    return encryptedBundleCache;
  }

  async function unlockWithPassphrase(passphrase, remember) {
    const bundle = await loadEncryptedBundle();
    const data = await decryptPayload(bundle, passphrase);
    state.raw = data;
    if (remember) {
      try { localStorage.setItem(SESSION_KEY, JSON.stringify({ p: passphrase, exp: Date.now() + 30 * 86400000 })); } catch {}
    } else {
      try { sessionStorage.setItem(SESSION_KEY, passphrase); } catch {}
    }
    $("authOverlay").classList.add("hidden");
    $("appShell").classList.remove("hidden");
    renderHeaderMeta();
    renderCurrentTab();
  }

  function bindGlobalEvents() {
    $("loginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const pw = $("loginPassword").value.trim();
      const rem = $("loginRemember").checked;
      const errEl = $("loginError");
      errEl.classList.add("hidden");
      $("loginSubmitBtn").disabled = true;
      $("loginSubmitBtn").textContent = "解密载入中...";
      try {
        await unlockWithPassphrase(pw, rem);
      } catch {
        errEl.textContent = "访问口令不正确或数据解密失败，请重试。";
        errEl.classList.remove("hidden");
      } finally {
        $("loginSubmitBtn").disabled = false;
        $("loginSubmitBtn").textContent = "解锁进入决策中心";
      }
    });

    $("brandSwitcher").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-brand]");
      if (!btn || btn.dataset.brand === state.brand) return;
      state.brand = btn.dataset.brand;
      document.querySelectorAll("#brandSwitcher .brand-btn").forEach((b) => b.classList.toggle("active", b.dataset.brand === state.brand));
      renderHeaderMeta();
      renderCurrentTab();
    });

    $("datePresetBar").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-preset]");
      if (btn) setDatePreset(btn.dataset.preset);
    });
    $("btnApplyCustomDate").addEventListener("click", () => {
      state.customStart = $("customStart").value || "2026-12-22";
      state.customEnd = $("customEnd").value || "2026-12-28";
      renderHeaderMeta();
      renderCurrentTab();
      showToast(`已应用自定义美西区间：${state.customStart} ~ ${state.customEnd}`);
    });

    $("navTabs").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-tab]");
      if (btn) switchTab(btn.dataset.tab);
    });

    $("btnOpenTargets").addEventListener("click", openTargetsDrawer);
    $("btnCloseTargets").addEventListener("click", () => $("targetsDrawer").classList.add("hidden"));
    $("btnSaveTargets").addEventListener("click", () => {
      const next = { DELLA: {}, BELLEZE: {} };
      document.querySelectorAll("#targetsDrawer [data-tbrand]").forEach((inp) => {
        const v = Number(inp.value);
        if (!Number.isNaN(v) && v > 0) next[inp.dataset.tbrand][inp.dataset.tkey] = v;
      });
      state.customTargets = next;
      try { localStorage.setItem(TARGETS_KEY, JSON.stringify(next)); } catch {}
      $("targetsDrawer").classList.add("hidden");
      renderCurrentTab();
      showToast("月度目标已保存并实时重算全部预测与进度");
    });
    $("btnResetTargets").addEventListener("click", () => {
      state.customTargets = {};
      try { localStorage.removeItem(TARGETS_KEY); } catch {}
      $("targetsDrawer").classList.add("hidden");
      renderCurrentTab();
      showToast("已恢复默认基准目标");
    });

    $("btnCloseProject").addEventListener("click", () => $("projectDrawer").classList.add("hidden"));
    $("btnCancelProject").addEventListener("click", () => $("projectDrawer").classList.add("hidden"));
    $("projectForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const id = $("pfId").value.trim();
      const item = {
        id: id || "opt-custom-" + Date.now(),
        brand: $("pfBrand").value, role: $("pfRole").value, owner: $("pfOwner").value.trim(),
        status: $("pfStatus").value, project: $("pfProject").value.trim(),
        before_metric: $("pfBefore").value.trim(), after_metric: $("pfAfter").value.trim(),
        impact: $("pfImpact").value.trim(), impact_dir: $("pfStatus").value === "有效" ? "up" : $("pfStatus").value === "无效/回滚" ? "down" : "warn",
        test_window: $("pfWindow").value.trim(), sample_size: $("pfSample").value.trim(),
        control_group: $("pfControl").value.trim(), promo_context: $("pfPromo").value.trim(),
        q1_problem: $("pfQ1").value.trim(), q2_impact: $("pfQ2").value.trim(),
        q3_action: $("pfQ3").value.trim(), q4_expected: $("pfQ4").value.trim(), q5_result: $("pfQ5").value.trim(),
        mcp_source: "团队在线录入（本地持久化）", is_custom: true,
      };
      const seededIds = new Set((state.raw?.optimization_tracker?.seeded_projects || []).map((x) => x.id));
      if (id && seededIds.has(id)) {
        state.customProjects.overrides = state.customProjects.overrides || {};
        state.customProjects.overrides[id] = { ...item, is_custom: false };
      } else if (id) {
        const idx = (state.customProjects.added || []).findIndex((x) => x.id === id);
        if (idx >= 0) state.customProjects.added[idx] = item;
        else state.customProjects.added.unshift(item);
      } else {
        state.customProjects.added = state.customProjects.added || [];
        state.customProjects.added.unshift(item);
      }
      saveProjectsStore();
      $("projectDrawer").classList.add("hidden");
      renderHeaderMeta();
      renderCurrentTab();
      showToast("优化项目与复盘五问已保存至品牌经验库");
    });

    $("btnOpenSettings").addEventListener("click", openSettingsDrawer);
    $("btnCloseSettings").addEventListener("click", () => $("settingsDrawer").classList.add("hidden"));
    $("btnExportMd").addEventListener("click", exportMarkdownBrief);
    $("btnThemeToggle").addEventListener("click", () => setTheme(getTheme() === "dark" ? "light" : "dark"));
    $("btnRefreshView").addEventListener("click", () => { renderHeaderMeta(); renderCurrentTab(); showToast("已按当前 PT 日期窗口刷新视图"); });
    $("btnLogout").addEventListener("click", () => {
      try { localStorage.removeItem(SESSION_KEY); sessionStorage.removeItem(SESSION_KEY); } catch {}
      location.reload();
    });
  }

  async function init() {
    loadLocalStores();
    bindGlobalEvents();
    startPtClock();
    try {
      const savedTheme = localStorage.getItem(THEME_KEY);
      if (savedTheme) setTheme(savedTheme);
    } catch {}

    let savedPw = null;
    try {
      const raw = JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
      if (raw && raw.p && raw.exp > Date.now()) savedPw = raw.p;
    } catch {}
    if (!savedPw) {
      try { savedPw = sessionStorage.getItem(SESSION_KEY); } catch {}
    }
    if (savedPw) {
      try {
        await unlockWithPassphrase(savedPw, true);
        return;
      } catch {}
    }
    $("authOverlay").classList.remove("hidden");
  }

  document.addEventListener("DOMContentLoaded", init);
})();
