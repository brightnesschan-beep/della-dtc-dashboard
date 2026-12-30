/* ==========================================================================
   DELLA & BELLEZE Dual-Brand DTC Executive Dashboard — Frontend Controller
   100% Self-Hosted, AES-256-GCM Encrypted Data, Interactive Targets & Alerts
   ========================================================================== */
(function () {
  "use strict";

  const STATIC_CFG = window.__STATIC_PAGES_CONFIG__ || { dataFile: "./data/dashboard_dual_v2.enc.json" };
  const SESSION_KEY = "della_belleze_auth_v2";
  const TARGETS_KEY = "della_belleze_targets_v2";
  const ALERT_STATUS_KEY = "della_belleze_alert_status_v2";
  const PROJECTS_KEY = "della_belleze_opt_projects_v3";
  const THEME_KEY = "della_belleze_theme_v2";

  const state = {
    brand: "ALL", // "ALL" | "DELLA" | "BELLEZE"
    activeTab: "overview",
    attrWindow: "7d", // "7d" | "daily"
    alertPrioFilter: "ALL", // "ALL" | "P0" | "P1" | "P2"
    alertOwnerFilter: "ALL", // "ALL" | "运营" | "广告" | "SEO"
    prodStrategyFilter: "ALL",
    prodSearch: "",
    prodSort: "mtd_sales",
    trackerRoleFilter: "ALL",
    trackerStatusFilter: "ALL",
    selSubTab: "video",
    campOnlyBad: false,
    expandedAlerts: {},
    expandedProjects: {},
    raw: null,
    passphrase: null,
    customTargets: {},
    alertStatuses: {},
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
    return sign + "$" + Math.abs(num).toLocaleString("en-US", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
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

  function deltaBadge(val, { type = "pct", invertGood = false, digits = 1 } = {}) {
    if (val === null || val === undefined || Number.isNaN(Number(val))) {
      return `<span class="delta flat">—</span>`;
    }
    const n = Number(val);
    const thresh = type === "pp" ? 0.05 : 0.3;
    let cls = "flat";
    let dot = "⚪";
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
      amber: "#d97706",
      red: dark ? "#ef4444" : "#dc2626",
      teal: "#0d9488",
    };
  }
  function mountChart(domId, option) {
    const el = $(domId);
    if (!el || typeof window.echarts === "undefined") return;
    if (state.charts[domId]) {
      try { state.charts[domId].dispose(); } catch {}
    }
    const inst = window.echarts.init(el);
    inst.setOption(option, true);
    state.charts[domId] = inst;
  }
  window.addEventListener("resize", () => {
    Object.values(state.charts).forEach((c) => { try { c.resize(); } catch {} });
  });

  // ---------- AES-256-GCM Decryption ----------
  function b64ToBytes(b64) {
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }

  async function decryptBundle(bundle, passphrase) {
    if (!bundle || !bundle.ct) throw new Error("数据包格式无效");
    if (!window.crypto || !window.crypto.subtle) {
      throw new Error("当前浏览器上下文不支持 WebCrypto 解密（请使用 HTTPS 或 localhost 访问）");
    }
    const enc = new TextEncoder();
    const keyMat = await window.crypto.subtle.importKey(
      "raw", enc.encode(passphrase), { name: "PBKDF2" }, false, ["deriveKey"]
    );
    const aesKey = await window.crypto.subtle.deriveKey(
      {
        name: "PBKDF2",
        salt: b64ToBytes(bundle.salt),
        iterations: Number(bundle.iter || 100000),
        hash: "SHA-256",
      },
      keyMat,
      { name: "AES-GCM", length: 256 },
      false,
      ["decrypt"]
    );
    try {
      const plain = await window.crypto.subtle.decrypt(
        { name: "AES-GCM", iv: b64ToBytes(bundle.iv) },
        aesKey,
        b64ToBytes(bundle.ct)
      );
      return JSON.parse(new TextDecoder().decode(plain));
    } catch {
      throw new Error("访问口令不正确，请重试");
    }
  }

  async function fetchAndDecrypt(passphrase) {
    const ver = STATIC_CFG.buildId ? `?v=${encodeURIComponent(STATIC_CFG.buildId)}` : "";
    const res = await fetch(`${STATIC_CFG.dataFile}${ver}`, { cache: "no-cache" });
    if (!res.ok) throw new Error(`加密数据加载失败 (HTTP ${res.status})`);
    const bundle = await res.json();
    return decryptBundle(bundle, passphrase);
  }

  // ---------- Custom Targets & Alert Status Storage ----------
  function loadLocalPrefs() {
    try {
      const t = localStorage.getItem(TARGETS_KEY);
      if (t) state.customTargets = JSON.parse(t);
    } catch {}
    try {
      const a = localStorage.getItem(ALERT_STATUS_KEY);
      if (a) state.alertStatuses = JSON.parse(a);
    } catch {}
    try {
      const p = localStorage.getItem(PROJECTS_KEY);
      if (p) state.customProjects = JSON.parse(p);
    } catch {}
  }

  function getBrandTargets(br) {
    const def = state.raw.brands[br].default_targets;
    const ov = state.customTargets[br] || {};
    return { ...def, ...ov };
  }

  function getCombinedTargets() {
    const dt = getBrandTargets("DELLA");
    const bt = getBrandTargets("BELLEZE");
    const ns = Number(dt.net_sales) + Number(bt.net_sales);
    const ord = Number(dt.orders) + Number(bt.orders);
    const ad = Number(dt.ad_spend) + Number(bt.ad_spend);
    const cp = Number(dt.contrib_profit) + Number(bt.contrib_profit);
    // Weighted averages for ratio targets
    const cvr = (Number(dt.cvr_pct) * Number(dt.net_sales) + Number(bt.cvr_pct) * Number(bt.net_sales)) / (ns || 1);
    const org = (Number(dt.organic_share_pct) * Number(dt.net_sales) + Number(bt.organic_share_pct) * Number(bt.net_sales)) / (ns || 1);
    return {
      net_sales: ns,
      orders: ord,
      ad_spend: ad,
      contrib_profit: cp,
      contrib_margin_pct: ns ? (cp / ns) * 100 : 0,
      mer: ad ? ns / ad : 0,
      cvr_pct: cvr,
      aov: ord ? ns / ord : 0,
      organic_share_pct: org,
    };
  }

  function hasCustomTargets() {
    return Object.keys(state.customTargets.DELLA || {}).length > 0 || Object.keys(state.customTargets.BELLEZE || {}).length > 0;
  }

  // ---------- Unified Active View (ALL / DELLA / BELLEZE) ----------
  function sumWindow(dObj, bObj) {
    const ns = dObj.net_sales + bObj.net_sales;
    const ord = dObj.orders + bObj.orders;
    const ad = dObj.ad_spend + bObj.ad_spend;
    const cp = dObj.contrib_profit + bObj.contrib_profit;
    const sess = dObj.sessions + bObj.sessions;
    const atc = dObj.atc_sessions + bObj.atc_sessions;
    const bchk = dObj.begin_checkout_sessions + bObj.begin_checkout_sessions;
    const purS = dObj.purchase_sessions + bObj.purchase_sessions;
    const orgRev = (dObj.organic_revenue || 0) + (bObj.organic_revenue || 0);
    // Estimate combined attributed total cleanly from each brand's share
    const dAttrTot = dObj.organic_share_pct > 0 ? (dObj.organic_revenue || 0) / (dObj.organic_share_pct / 100) : dObj.net_sales;
    const bAttrTot = bObj.organic_share_pct > 0 ? (bObj.organic_revenue || 0) / (bObj.organic_share_pct / 100) : bObj.net_sales;
    const combAttrTot = dAttrTot + bAttrTot;
    return {
      net_sales: ns,
      orders: ord,
      aov: ord ? ns / ord : 0,
      ad_spend: ad,
      google_spend: dObj.google_spend + bObj.google_spend,
      google_clicks: dObj.google_clicks + bObj.google_clicks,
      meta_spend: dObj.meta_spend + bObj.meta_spend,
      meta_clicks: dObj.meta_clicks + bObj.meta_clicks,
      bing_spend: dObj.bing_spend + bObj.bing_spend,
      pinterest_spend: (dObj.pinterest_spend || 0) + (bObj.pinterest_spend || 0),
      contrib_profit: cp,
      contrib_margin_pct: ns ? (cp / ns) * 100 : 0,
      mer: ad ? ns / ad : null,
      sessions: sess,
      atc_sessions: atc,
      atc_rate_pct: sess ? (atc / sess) * 100 : 0,
      begin_checkout_sessions: bchk,
      purchase_sessions: purS,
      checkout_comp_pct: bchk ? (purS / bchk) * 100 : null,
      cvr_pct: sess ? (ord / sess) * 100 : 0,
      gsc_clicks: (dObj.gsc_clicks || 0) + (bObj.gsc_clicks || 0),
      organic_revenue: orgRev,
      organic_share_pct: combAttrTot ? (orgRev / combAttrTot) * 100 : 0,
    };
  }

  function getActiveView() {
    const D = state.raw.brands.DELLA;
    const B = state.raw.brands.BELLEZE;
    if (state.brand === "DELLA") {
      return {
        isCombined: false,
        brandKey: "DELLA",
        label: "DELLA 独立站 (dellahome.com)",
        targets: getBrandTargets("DELLA"),
        kpis: D.kpis,
        profit: D.profit,
        attribution_factors: D.attribution_factors,
        alerts: D.alerts,
        daily: D.daily,
        monthly: D.monthly,
        attribuly_mtd: D.attribuly_mtd,
        ga4_channels_7d: D.ga4_channels_7d,
        ga4_pdp_atc_7d: D.ga4_pdp_atc_7d,
        campaigns: D.campaigns,
        inventory: D.inventory,
        seo: D.seo,
        checkout_health: D.checkout_health,
      };
    }
    if (state.brand === "BELLEZE") {
      return {
        isCombined: false,
        brandKey: "BELLEZE",
        label: "BELLEZE 独立站 (belleze.com)",
        targets: getBrandTargets("BELLEZE"),
        kpis: B.kpis,
        profit: B.profit,
        attribution_factors: B.attribution_factors,
        alerts: B.alerts,
        daily: B.daily,
        monthly: B.monthly,
        attribuly_mtd: B.attribuly_mtd,
        ga4_channels_7d: B.ga4_channels_7d,
        ga4_pdp_atc_7d: B.ga4_pdp_atc_7d,
        campaigns: B.campaigns,
        inventory: B.inventory,
        seo: B.seo,
        checkout_health: B.checkout_health,
      };
    }

    // Combined ALL (DELLA + BELLEZE)
    const mtd = sumWindow(D.kpis.mtd, B.kpis.mtd);
    const d28 = sumWindow(D.kpis.d28, B.kpis.d28);
    const d27 = sumWindow(D.kpis.d27, B.kpis.d27);
    const w7 = sumWindow(D.kpis.w7, B.kpis.w7);
    const w7_prev = sumWindow(D.kpis.w7_prev, B.kpis.w7_prev);

    // Exact Attribuly MTD combined organic share
    const totAttrMtd = (D.attribuly_mtd.total_revenue || 0) + (B.attribuly_mtd.total_revenue || 0);
    const orgAttrMtd = (D.attribuly_mtd.organic_revenue || 0) + (B.attribuly_mtd.organic_revenue || 0);
    mtd.organic_revenue = orgAttrMtd;
    mtd.organic_share_pct = totAttrMtd ? (orgAttrMtd / totAttrMtd) * 100 : 0;

    // Sales-weighted pre-ad margin & break-even MER
    const preAdSum = D.kpis.mtd.net_sales * (D.profit.pre_ad_margin_pct / 100) + B.kpis.mtd.net_sales * (B.profit.pre_ad_margin_pct / 100);
    const combPreAdPct = mtd.net_sales ? (preAdSum / mtd.net_sales) * 100 : 27.5;
    const combBreakeven = combPreAdPct > 0 ? 100 / combPreAdPct : 3.65;

    // Combined daily series (Dec + Nov)
    const bDayMap = {};
    B.daily.forEach((r) => { bDayMap[r.day] = r; });
    const daily = D.daily.map((dr) => {
      const br = bDayMap[dr.day];
      if (!br) return dr;
      const ns = dr.net_sales + br.net_sales;
      const ad = dr.ad_spend + br.ad_spend;
      const cp = dr.contrib_profit + br.contrib_profit;
      const ord = dr.orders + br.orders;
      const sess = dr.sessions + br.sessions;
      const atc = dr.atc_sessions + br.atc_sessions;
      const bchk = dr.begin_checkout_sessions + br.begin_checkout_sessions;
      const pur = dr.purchase_sessions + br.purchase_sessions;
      return {
        day: dr.day,
        net_sales: ns,
        orders: ord,
        aov: ord ? ns / ord : 0,
        ad_spend: ad,
        google_spend: dr.google_spend + br.google_spend,
        meta_spend: dr.meta_spend + br.meta_spend,
        bing_spend: dr.bing_spend + br.bing_spend,
        pinterest_spend: (dr.pinterest_spend || 0) + (br.pinterest_spend || 0),
        contrib_profit: cp,
        contrib_margin_pct: ns ? (cp / ns) * 100 : 0,
        mer: ad ? ns / ad : null,
        sessions: sess,
        atc_sessions: atc,
        atc_rate_pct: sess ? (atc / sess) * 100 : 0,
        begin_checkout_sessions: bchk,
        purchase_sessions: pur,
        checkout_comp_pct: bchk ? (pur / bchk) * 100 : null,
        cvr_pct: sess ? (ord / sess) * 100 : 0,
        gsc_clicks: dr.gsc_clicks !== null && br.gsc_clicks !== null ? dr.gsc_clicks + br.gsc_clicks : null,
        gsc_impressions: dr.gsc_impressions !== null && br.gsc_impressions !== null ? dr.gsc_impressions + br.gsc_impressions : null,
      };
    });

    // Combined monthly series
    const bMonMap = {};
    B.monthly.forEach((m) => { bMonMap[m.month] = m; });
    const monthly = D.monthly.map((dm) => {
      const bm = bMonMap[dm.month] || { net_sales: 0, orders: 0, google_spend: 0, meta_spend: 0, bing_spend: 0, pinterest_spend: 0, total_ad_spend: 0, sessions: 0, gsc_clicks: 0 };
      const ns = dm.net_sales + bm.net_sales;
      const ad = dm.total_ad_spend + bm.total_ad_spend;
      const ord = dm.orders + bm.orders;
      const sess = dm.sessions + bm.sessions;
      return {
        month: dm.month,
        net_sales: ns,
        orders: ord,
        aov: ord ? ns / ord : 0,
        google_spend: dm.google_spend + bm.google_spend,
        meta_spend: dm.meta_spend + bm.meta_spend,
        bing_spend: dm.bing_spend + bm.bing_spend,
        pinterest_spend: (dm.pinterest_spend || 0) + (bm.pinterest_spend || 0),
        total_ad_spend: ad,
        mer: ad ? ns / ad : null,
        sessions: sess,
        cvr_pct: sess ? (ord / sess) * 100 : 0,
        gsc_clicks: (dm.gsc_clicks || 0) + (bm.gsc_clicks || 0),
      };
    });

    // Combined 7 attribution factors with DELLA + BELLEZE split
    function combineFactors(mode) {
      const df = D.attribution_factors[mode];
      const bf = B.attribution_factors[mode];
      const cur = mode === "7d" ? w7 : d28;
      const prev = mode === "7d" ? w7_prev : d27;
      return df.map((item, idx) => {
        const bItem = bf[idx];
        let cVal, pVal, dPct = null, dPp = null, detail = "";
        if (item.key === "google_ads_traffic" || item.key === "meta_ads_traffic" || item.key === "seo_organic_traffic") {
          cVal = (item.current || 0) + (bItem.current || 0);
          pVal = (item.previous || 0) + (bItem.previous || 0);
          dPct = pctDelta(cVal, pVal);
          detail = `DELLA ${fmtInt(item.current)} / BELLEZE ${fmtInt(bItem.current)}`;
        } else if (item.key === "pdp_atc_rate") {
          cVal = cur.atc_rate_pct;
          pVal = prev.atc_rate_pct;
          dPp = ppDelta(cVal, pVal);
          detail = `合并加购会话 ${fmtInt(cur.atc_sessions)} / 总会话 ${fmtInt(cur.sessions)}`;
        } else if (item.key === "checkout_comp_rate") {
          if (mode === "daily" && bItem.anomaly_flag) {
            cVal = item.current;
            pVal = item.previous;
            dPp = ppDelta(cVal, pVal);
            detail = `DELLA ${fmtPct(item.current, 1)}；BELLEZE 12-28 GA4 begin_checkout 异常（见 P0 预警）`;
          } else {
            cVal = cur.checkout_comp_pct;
            pVal = prev.checkout_comp_pct;
            dPp = ppDelta(cVal, pVal);
            detail = `合并结账完成 ${fmtInt(cur.purchase_sessions)} / ${fmtInt(cur.begin_checkout_sessions)}`;
          }
        } else if (item.key === "aov") {
          cVal = cur.aov;
          pVal = prev.aov;
          dPct = pctDelta(cVal, pVal);
          detail = `DELLA ${fmtUSD(item.current, 0)} / BELLEZE ${fmtUSD(bItem.current, 0)}`;
        } else {
          // hero_sku_avail
          const totChk = D.inventory.hero_checked + B.inventory.hero_checked;
          const totIn = D.inventory.hero_in_stock + B.inventory.hero_in_stock;
          cVal = totChk ? (totIn / totChk) * 100 : 100;
          pVal = 100;
          dPp = ppDelta(cVal, 100);
          const totRisk = D.inventory.ads_stock_risks.length + B.inventory.ads_stock_risks.length;
          detail = `双品牌 Top 40 主推 ${totIn}/${totChk} 有货 · 广告缺货/低库存引流风险 ${totRisk} 款`;
        }
        return {
          ...item,
          current: cVal,
          previous: pVal,
          delta_pct: dPct,
          delta_pp: dPp,
          detail,
          della_item: item,
          belleze_item: bItem,
        };
      });
    }

    // Merge alerts sorted by P0 -> P1 -> P2
    const prioOrd = { P0: 0, P1: 1, P2: 2 };
    const alerts = [...D.alerts, ...B.alerts].sort((a, b) => (prioOrd[a.priority] ?? 9) - (prioOrd[b.priority] ?? 9));

    // Merge Attribuly channels
    const chMap = {};
    [...D.attribuly_mtd.channels, ...B.attribuly_mtd.channels].forEach((c) => {
      if (!chMap[c.channel]) chMap[c.channel] = { channel: c.channel, revenue: 0, orders: 0, spend: 0, hasSpend: false };
      chMap[c.channel].revenue += c.revenue;
      chMap[c.channel].orders += c.orders;
      if (c.spend !== null && c.spend !== undefined) {
        chMap[c.channel].spend += c.spend;
        chMap[c.channel].hasSpend = true;
      }
    });
    const mergedCh = Object.values(chMap)
      .map((c) => ({
        channel: c.channel,
        revenue: c.revenue,
        orders: c.orders,
        spend: c.hasSpend ? c.spend : null,
        roas: c.hasSpend && c.spend > 0 ? c.revenue / c.spend : null,
      }))
      .sort((a, b) => b.revenue - a.revenue);

    // Merge campaigns with brand tag
    const mergedCamps = [
      ...D.campaigns.campaigns_7d.map((c) => ({ ...c, brand: "DELLA" })),
      ...B.campaigns.campaigns_7d.map((c) => ({ ...c, brand: "BELLEZE" })),
    ].sort((a, b) => b.spend_7d - a.spend_7d);
    const mergedBadCamps = [
      ...D.campaigns.below_breakeven_7d.map((c) => ({ ...c, brand: "DELLA" })),
      ...B.campaigns.below_breakeven_7d.map((c) => ({ ...c, brand: "BELLEZE" })),
    ].sort((a, b) => b.spend_7d - a.spend_7d);

    return {
      isCombined: true,
      brandKey: "ALL",
      label: "DELLA + BELLEZE 双品牌合并",
      targets: getCombinedTargets(),
      kpis: { d28, d27, mtd, w7, w7_prev },
      profit: {
        pre_ad_margin_pct: Number(combPreAdPct.toFixed(2)),
        breakeven_mer: Number(combBreakeven.toFixed(2)),
        margin_source: `DELLA ${D.profit.pre_ad_margin_pct}% / BELLEZE ${B.profit.pre_ad_margin_pct}% 销售额加权`,
        workbook_dec_profit: D.profit.workbook_dec_profit + B.profit.workbook_dec_profit,
        workbook_dec_sales: D.profit.workbook_dec_sales + B.profit.workbook_dec_sales,
        workbook_dec_cutoff: D.profit.workbook_dec_cutoff,
      },
      attribution_factors: {
        "7d": combineFactors("7d"),
        daily: combineFactors("daily"),
      },
      alerts,
      daily,
      monthly,
      attribuly_mtd: { total_revenue: totAttrMtd, organic_revenue: orgAttrMtd, organic_share_pct: mtd.organic_share_pct, channels: mergedCh },
      campaigns: {
        campaigns_7d: mergedCamps,
        below_breakeven_7d: mergedBadCamps,
        below_be_spend_7d: D.campaigns.below_be_spend_7d + B.campaigns.below_be_spend_7d,
        below_be_rev_7d: D.campaigns.below_be_rev_7d + B.campaigns.below_be_rev_7d,
      },
      della: D,
      belleze: B,
    };
  }

  // ---------- Render Meta & Intraday Pulse ----------
  function renderHeaderMeta() {
    const m = state.raw.meta;
    const v = getActiveView();
    $("appTitle").textContent =
      state.brand === "ALL"
        ? "DELLA & BELLEZE 双品牌独立站高管决策看板"
        : state.brand === "DELLA"
        ? "DELLA 独立站高管决策看板 (dellahome.com)"
        : "BELLEZE 独立站高管决策看板 (belleze.com)";
    $("brandMarkBadge").textContent = state.brand === "ALL" ? "D·B" : state.brand === "DELLA" ? "DL" : "BZ";
    $("metaDateRange").textContent = `美西闭日口径：2026-12-01 ~ ${m.latest_closed_day}（已过 ${m.days_elapsed}/${m.days_in_month} 天 · 时间进度 ${m.time_progress_pct}%）`;
    const syncDt = new Date(m.generated_at_utc);
    $("metaLastSync").textContent = `MCP 快照：${syncDt.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })}`;

    // Alert badge on Tab 1
    const p0Count = v.alerts.filter((a) => a.priority === "P0" && (state.alertStatuses[a.id] || a.default_status) !== "已解决").length;
    const openCount = v.alerts.filter((a) => (state.alertStatuses[a.id] || a.default_status) !== "已解决").length;
    const badge = $("navAlertBadge");
    if (openCount > 0) {
      badge.textContent = p0Count > 0 ? `${p0Count} P0 / ${openCount}` : `${openCount}`;
      badge.classList.remove("hidden");
    } else {
      badge.classList.add("hidden");
    }

    const trBadge = $("navTrackerBadge");
    if (trBadge && typeof getAllProjects === "function") {
      const projs = getAllProjects().filter((p) => state.brand === "ALL" || p.brand === state.brand);
      if (projs.length > 0) {
        trBadge.textContent = `${projs.length}`;
        trBadge.classList.remove("hidden");
      } else {
        trBadge.classList.add("hidden");
      }
    }

    // Intraday Pulse Strip
    const p = state.raw.pulse || {};
    $("pulseDateTag").textContent = `今日盘中暂定 · ${p.metric_date_pacific || "PT"}`;
    const db = p.by_brand?.DELLA || { shopify_sales: 0, shopify_orders: 0, ad_spend: 0 };
    const bb = p.by_brand?.BELLEZE || { shopify_sales: 0, shopify_orders: 0, ad_spend: 0 };
    if (state.brand === "DELLA") {
      $("pulseMetrics").innerHTML = `
        <span class="pulse-item">DELLA 盘中净销<strong>${fmtUSD(db.shopify_sales, 0)}</strong> (${db.shopify_orders}单)</span>
        <span class="pulse-item">盘中广告花费<strong>${fmtUSD(db.ad_spend, 2)}</strong></span>`;
    } else if (state.brand === "BELLEZE") {
      $("pulseMetrics").innerHTML = `
        <span class="pulse-item">BELLEZE 盘中净销<strong>${fmtUSD(bb.shopify_sales, 0)}</strong> (${bb.shopify_orders}单)</span>
        <span class="pulse-item">盘中广告花费<strong>${fmtUSD(bb.ad_spend, 2)}</strong></span>`;
    } else {
      $("pulseMetrics").innerHTML = `
        <span class="pulse-item">双品牌盘中净销<strong>${fmtUSD(db.shopify_sales + bb.shopify_sales, 0)}</strong></span>
        <span class="pulse-item">DELLA 花费<strong>${fmtUSD(db.ad_spend, 2)}</strong></span>
        <span class="pulse-item">BELLEZE 花费<strong>${fmtUSD(bb.ad_spend, 2)}</strong></span>`;
    }
    $("pulseNotice").textContent = `美西盘中零点刚过（观测 ${p.observed_at_pacific ? p.observed_at_pacific.slice(11, 16) : ""} PT）· 复盘与决策以闭日 ${m.latest_closed_day} 为准`;
  }

  // ---------- TAB 1: 经营决策首屏 (Executive First Screen) ----------
  function renderOverview() {
    const m = state.raw.meta;
    const v = getActiveView();
    const D = state.raw.brands.DELLA;
    const B = state.raw.brands.BELLEZE;
    const t = v.targets;
    const d28 = v.kpis.d28;
    const d27 = v.kpis.d27;
    const mtd = v.kpis.mtd;

    // Pacing & Monthly Target Forecast calculations
    const timePct = (m.days_elapsed / m.days_in_month) * 100;
    const salesAchPct = t.net_sales > 0 ? (mtd.net_sales / t.net_sales) * 100 : 0;
    const profitAchPct = t.contrib_profit > 0 ? (mtd.contrib_profit / t.contrib_profit) * 100 : 0;
    const orderAchPct = t.orders > 0 ? (mtd.orders / t.orders) * 100 : 0;
    const adAchPct = t.ad_spend > 0 ? (mtd.ad_spend / t.ad_spend) * 100 : 0;

    const projSales = (mtd.net_sales / m.days_elapsed) * m.days_in_month;
    const projProfit = (mtd.contrib_profit / m.days_elapsed) * m.days_in_month;
    const remSalesGap = Math.max(0, t.net_sales - mtd.net_sales);
    const reqDailySales = m.days_remaining > 0 ? remSalesGap / m.days_remaining : 0;
    const remAdBudget = t.ad_spend - mtd.ad_spend;
    const remDailyAd = m.days_remaining > 0 ? remAdBudget / m.days_remaining : 0;

    const salesPacingGap = salesAchPct - timePct;
    const profitPacingGap = profitAchPct - timePct;
    const pacingColor = (gap) => (gap >= -3 ? "ok" : gap >= -12 ? "warn" : "bad");

    const merHeadroom = mtd.mer !== null ? mtd.mer - v.profit.breakeven_mer : null;
    const adSpendRatio = mtd.net_sales > 0 ? (mtd.ad_spend / mtd.net_sales) * 100 : 0;

    // 9 Core KPI Rows (exact order requested by executive!)
    const kpiRows = [
      {
        name: "净销售额",
        highlight: false,
        yest: fmtUSD(d28.net_sales, 0),
        delta: deltaBadge(pctDelta(d28.net_sales, d27.net_sales)),
        mtd: fmtUSD(mtd.net_sales, 0),
        target: fmtUSD(t.net_sales, 0),
        ach: salesAchPct,
        achKind: "target",
        split: v.isCombined ? `D ${fmtUSD(D.kpis.mtd.net_sales, 0)} · B ${fmtUSD(B.kpis.mtd.net_sales, 0)}` : "",
      },
      {
        name: "订单量",
        highlight: false,
        yest: fmtInt(d28.orders),
        delta: deltaBadge(pctDelta(d28.orders, d27.orders)),
        mtd: fmtInt(mtd.orders),
        target: fmtInt(t.orders),
        ach: orderAchPct,
        achKind: "target",
        split: v.isCombined ? `D ${fmtInt(D.kpis.mtd.orders)} · B ${fmtInt(B.kpis.mtd.orders)}` : "",
      },
      {
        name: "广告花费",
        sub: v.brandKey === "DELLA" ? "Google+Meta双户+Bing" : v.brandKey === "BELLEZE" ? "Google+Meta双户+Bing+Pinterest" : "全渠道官方广告",
        highlight: false,
        yest: fmtUSD(d28.ad_spend, 0),
        delta: deltaBadge(pctDelta(d28.ad_spend, d27.ad_spend), { invertGood: true }),
        mtd: fmtUSD(mtd.ad_spend, 0),
        target: fmtUSD(t.ad_spend, 0),
        ach: adAchPct,
        achKind: "budget",
        split: v.isCombined ? `D ${fmtUSD(D.kpis.mtd.ad_spend, 0)} · B ${fmtUSD(B.kpis.mtd.ad_spend, 0)}` : "",
      },
      {
        name: "广告后贡献利润",
        sub: `广告前贡献率 ${v.profit.pre_ad_margin_pct}% − 广告费`,
        highlight: true,
        yest: fmtUSD(d28.contrib_profit, 0),
        delta: deltaBadge(pctDelta(d28.contrib_profit, d27.contrib_profit)),
        mtd: fmtUSD(mtd.contrib_profit, 0),
        target: fmtUSD(t.contrib_profit, 0),
        ach: profitAchPct,
        achKind: "target",
        split: v.isCombined ? `D ${fmtUSD(D.kpis.mtd.contrib_profit, 0)} · B ${fmtUSD(B.kpis.mtd.contrib_profit, 0)}` : "",
      },
      {
        name: "广告后贡献利润率",
        highlight: false,
        yest: fmtPct(d28.contrib_margin_pct, 2),
        delta: deltaBadge(ppDelta(d28.contrib_margin_pct, d27.contrib_margin_pct), { type: "pp", digits: 2 }),
        mtd: fmtPct(mtd.contrib_margin_pct, 2),
        target: fmtPct(t.contrib_margin_pct, 1),
        ach: null,
        split: v.isCombined ? `D ${fmtPct(D.kpis.mtd.contrib_margin_pct, 2)} · B ${fmtPct(B.kpis.mtd.contrib_margin_pct, 2)}` : "",
      },
      {
        name: "综合 MER",
        sub: `保本线 ${v.profit.breakeven_mer.toFixed(2)}x`,
        highlight: true,
        yest: fmtX(d28.mer),
        delta: deltaBadge(pctDelta(d28.mer, d27.mer)),
        mtd: fmtX(mtd.mer),
        target: fmtX(t.mer),
        ach: null,
        split: v.isCombined ? `D ${fmtX(D.kpis.mtd.mer)} · B ${fmtX(B.kpis.mtd.mer)}` : "",
      },
      {
        name: "网站转化率",
        sub: "Shopify订单 ÷ GA4会话",
        highlight: false,
        yest: fmtPct(d28.cvr_pct, 2),
        delta: deltaBadge(ppDelta(d28.cvr_pct, d27.cvr_pct), { type: "pp", digits: 2 }),
        mtd: fmtPct(mtd.cvr_pct, 2),
        target: fmtPct(t.cvr_pct, 2),
        ach: null,
        split: v.isCombined ? `D ${fmtPct(D.kpis.mtd.cvr_pct, 2)} · B ${fmtPct(B.kpis.mtd.cvr_pct, 2)}` : "",
      },
      {
        name: "客单价",
        highlight: false,
        yest: fmtUSD(d28.aov, 2),
        delta: deltaBadge(pctDelta(d28.aov, d27.aov)),
        mtd: fmtUSD(mtd.aov, 2),
        target: fmtUSD(t.aov, 0),
        ach: null,
        split: v.isCombined ? `D ${fmtUSD(D.kpis.mtd.aov, 0)} · B ${fmtUSD(B.kpis.mtd.aov, 0)}` : "",
      },
      {
        name: "自然搜索销售额占比",
        sub: "Attribuly Organic 归因占比",
        highlight: false,
        yest: fmtPct(d28.organic_share_pct, 1),
        delta: deltaBadge(ppDelta(d28.organic_share_pct, d27.organic_share_pct), { type: "pp", digits: 1 }),
        mtd: fmtPct(mtd.organic_share_pct, 1),
        target: fmtPct(t.organic_share_pct, 1),
        ach: null,
        split: v.isCombined ? `D ${fmtPct(D.kpis.mtd.organic_share_pct, 1)} · B ${fmtPct(B.kpis.mtd.organic_share_pct, 1)}` : "",
      },
    ];

    function renderAchCell(ach, kind) {
      if (ach === null || ach === undefined) return "—";
      const barPct = Math.min(100, Math.max(0, ach));
      let color = "var(--positive)";
      if (kind === "budget") {
        color = ach > timePct + 5 ? "var(--critical)" : ach > timePct ? "var(--warning)" : "var(--positive)";
      } else {
        color = ach >= timePct - 3 ? "var(--positive)" : ach >= timePct - 12 ? "var(--warning)" : "var(--critical)";
      }
      return `<span class="ach-cell">
        <span class="mini-bar"><span class="mini-bar-fill" style="width:${barPct}%;background:${color};"></span></span>
        <strong>${ach.toFixed(1)}%</strong>
      </span>`;
    }

    // Attribution factors (7d or daily)
    const factors = v.attribution_factors[state.attrWindow] || [];
    function formatFactorVal(f, val) {
      if (val === null || val === undefined) return "异常/缺值";
      if (f.unit === "usd") return fmtUSD(val, 0);
      if (f.unit === "pct") return fmtPct(val, 2);
      return fmtInt(val);
    }
    function factorVerdict(f) {
      if (f.anomaly_flag) return `<span class="tag bad">🔴 链路/埋点异常</span>`;
      if (f.delta_type === "stock") {
        const risks = v.isCombined
          ? D.inventory.ads_stock_risks.length + B.inventory.ads_stock_risks.length
          : v.inventory.ads_stock_risks.length;
        if (f.current < 90) return `<span class="tag bad">🔴 断货拖累</span>`;
        if (risks > 0) return `<span class="tag warn">🟠 主推稳/广告低库存风险</span>`;
        return `<span class="tag ok">🟢 库存充足</span>`;
      }
      const d = f.delta_type === "pp" ? f.delta_pp : f.delta_pct;
      if (d === null || d === undefined) return `<span class="tag">—</span>`;
      const big = f.delta_type === "pp" ? 0.25 : 5;
      if (d >= big) return `<span class="tag ok">🟢 增长拉动</span>`;
      if (d <= -big) return `<span class="tag bad">🔴 下滑主因</span>`;
      if (d < 0) return `<span class="tag warn">🟡 轻度承压</span>`;
      return `<span class="tag">⚪ 基本持平</span>`;
    }

    // Filtered Alerts
    const filteredAlerts = v.alerts.filter((a) => {
      if (state.alertPrioFilter !== "ALL" && a.priority !== state.alertPrioFilter) return false;
      if (state.alertOwnerFilter !== "ALL" && !a.owner.includes(state.alertOwnerFilter)) return false;
      return true;
    });
    const p0Cnt = v.alerts.filter((a) => a.priority === "P0").length;
    const p1Cnt = v.alerts.filter((a) => a.priority === "P1").length;
    const p2Cnt = v.alerts.filter((a) => a.priority === "P2").length;

    const statusOptions = ["待处理", "排查中", "待分析", "待优化", "已解决"];
    function statusClass(st) {
      if (st === "已解决") return "st-done";
      if (st === "排查中") return "st-doing";
      return "st-todo";
    }

    $("tab-overview").innerHTML = `
      <!-- Top 3 Executive Focus Pillars -->
      <div class="hero-pillars">
        <!-- Pillar 1: 广告后贡献利润 -->
        <div class="pillar-card pillar-profit">
          <div>
            <div class="pillar-head">
              <span class="pillar-title">重点监控 ① · 广告后贡献利润</span>
              <span class="pillar-tag profit">盈利核心</span>
            </div>
            <div class="pillar-main-val" style="margin-top:8px;">
              <span>${fmtUSD(mtd.contrib_profit, 0)}</span>
              <span class="pillar-sub-rate">利润率 ${fmtPct(mtd.contrib_margin_pct, 2)}</span>
            </div>
          </div>
          <div class="pillar-kv-row">
            <div class="kv-item">
              <span class="kv-label">昨日 (12-28) 贡献利润</span>
              <span class="kv-val">${fmtUSD(d28.contrib_profit, 0)} ${deltaBadge(pctDelta(d28.contrib_profit, d27.contrib_profit))}</span>
            </div>
            <div class="kv-item">
              <span class="kv-label">MSKU 成本表净利 (至12-29)</span>
              <span class="kv-val">${fmtUSD(v.profit.workbook_dec_profit, 0)}</span>
            </div>
          </div>
          <div class="brand-split-bar">
            ${
              v.isCombined
                ? `<span class="brand-pill della">DELLA ${fmtUSD(D.kpis.mtd.contrib_profit, 0)} (${fmtPct(D.kpis.mtd.contrib_margin_pct, 1)})</span>
                   <span class="brand-pill belleze">BELLEZE ${fmtUSD(B.kpis.mtd.contrib_profit, 0)} (${fmtPct(B.kpis.mtd.contrib_margin_pct, 1)})</span>`
                : `<span>广告前贡献率 <strong>${v.profit.pre_ad_margin_pct}%</strong> · ${esc(v.profit.margin_source)}</span>`
            }
          </div>
        </div>

        <!-- Pillar 2: 综合 MER -->
        <div class="pillar-card pillar-mer">
          <div>
            <div class="pillar-head">
              <span class="pillar-title">重点监控 ② · 综合 MER</span>
              <span class="pillar-tag mer">投产效率</span>
            </div>
            <div class="pillar-main-val" style="margin-top:8px;">
              <span>${fmtX(mtd.mer)}</span>
              <span class="pillar-sub-rate">目标 ${fmtX(t.mer)}</span>
            </div>
          </div>
          <div class="pillar-kv-row">
            <div class="kv-item">
              <span class="kv-label">昨日 (12-28) MER</span>
              <span class="kv-val">${fmtX(d28.mer)} ${deltaBadge(pctDelta(d28.mer, d27.mer))}</span>
            </div>
            <div class="kv-item">
              <span class="kv-label">盈亏平衡 MER 线</span>
              <span class="kv-val">${fmtX(v.profit.breakeven_mer)} <span class="tag ${merHeadroom >= 0.5 ? "ok" : merHeadroom >= 0 ? "warn" : "bad"}">${merHeadroom >= 0 ? "+" : ""}${merHeadroom?.toFixed(2)}x</span></span>
            </div>
          </div>
          <div class="brand-split-bar">
            ${
              v.isCombined
                ? `<span class="brand-pill della">DELLA ${fmtX(D.kpis.mtd.mer)} (保本 ${D.profit.breakeven_mer}x)</span>
                   <span class="brand-pill belleze">BELLEZE ${fmtX(B.kpis.mtd.mer)} (保本 ${B.profit.breakeven_mer}x)</span>`
                : `<span>广告费率 <strong>${fmtPct(adSpendRatio, 1)}</strong> · 安全利润余量 <strong>+${(v.profit.pre_ad_margin_pct - adSpendRatio).toFixed(2)}pp</strong></span>`
            }
          </div>
        </div>

        <!-- Pillar 3: 月度目标预测与进度追踪 (All 7 required metrics) -->
        <div class="pillar-card pillar-forecast hero-pillar-forecast">
          <div class="pillar-head">
            <span class="pillar-title">重点监控 ③ · 月度目标预测与进度追踪（2026-12 · 剩余 ${m.days_remaining} 天）</span>
            <button class="btn btn-sm" id="btnInlineEditTarget">${hasCustomTargets() ? "已自定义目标 · 编辑" : "默认基准目标 · 编辑"}</button>
          </div>

          <div class="pacing-bars">
            <div class="pacing-row">
              <div class="pacing-label-row">
                <span><strong>当前时间进度</strong>（已过 ${m.days_elapsed} / ${m.days_in_month} 天）</span>
                <strong>${timePct.toFixed(1)}%</strong>
              </div>
              <div class="pacing-track"><div class="pacing-fill time" style="width:${Math.min(100, timePct)}%;"></div></div>
            </div>
            <div class="pacing-row">
              <div class="pacing-label-row">
                <span><strong>当前销售目标达成进度</strong>（${fmtUSD(mtd.net_sales, 0)} / ${fmtUSD(t.net_sales, 0)}）</span>
                <span><strong>${salesAchPct.toFixed(1)}%</strong> <span class="tag ${pacingColor(salesPacingGap)}">${salesPacingGap >= 0 ? "快于进度 +" : "落后进度 "}${salesPacingGap.toFixed(1)}pp</span></span>
              </div>
              <div class="pacing-track">
                <div class="pacing-fill ${pacingColor(salesPacingGap)}" style="width:${Math.min(100, salesAchPct)}%;"></div>
                <div class="pacing-marker" style="left:${Math.min(100, timePct)}%;" title="当前时间进度线 ${timePct.toFixed(1)}%"></div>
              </div>
            </div>
            <div class="pacing-row">
              <div class="pacing-label-row">
                <span><strong>当前利润目标达成进度</strong>（${fmtUSD(mtd.contrib_profit, 0)} / ${fmtUSD(t.contrib_profit, 0)}）</span>
                <span><strong>${profitAchPct.toFixed(1)}%</strong> <span class="tag ${pacingColor(profitPacingGap)}">${profitPacingGap >= 0 ? "快于进度 +" : "落后进度 "}${profitPacingGap.toFixed(1)}pp</span></span>
              </div>
              <div class="pacing-track">
                <div class="pacing-fill ${pacingColor(profitPacingGap)}" style="width:${Math.min(100, Math.max(0, profitAchPct))}%;"></div>
                <div class="pacing-marker" style="left:${Math.min(100, timePct)}%;" title="当前时间进度线 ${timePct.toFixed(1)}%"></div>
              </div>
            </div>
          </div>

          <div class="forecast-grid">
            <div class="fcast-box">
              <div class="kv-label">预计月底销售额</div>
              <div class="kv-val">${fmtUSD(projSales, 0)}</div>
              <div class="fcast-sub">预计达成 ${t.net_sales ? (projSales / t.net_sales * 100).toFixed(1) : "—"}%</div>
            </div>
            <div class="fcast-box">
              <div class="kv-label">预计月底利润</div>
              <div class="kv-val">${fmtUSD(projProfit, 0)}</div>
              <div class="fcast-sub">预计达成 ${t.contrib_profit ? (projProfit / t.contrib_profit * 100).toFixed(1) : "—"}%</div>
            </div>
            <div class="fcast-box">
              <div class="kv-label">剩余每天需完成销售额</div>
              <div class="kv-val">${remSalesGap > 0 ? fmtUSD(reqDailySales, 0) : "已达标"}</div>
              <div class="fcast-sub">${remSalesGap > 0 ? `缺口 ${fmtUSD(remSalesGap, 0)} / ${m.days_remaining}天` : `超额 +${fmtUSD(mtd.net_sales - t.net_sales, 0)}`}</div>
            </div>
            <div class="fcast-box">
              <div class="kv-label">剩余可用广告预算</div>
              <div class="kv-val" style="color:${remAdBudget < 0 ? "var(--critical)" : "inherit"};">${fmtUSD(remAdBudget, 0)}</div>
              <div class="fcast-sub">${remAdBudget >= 0 ? `剩余日均可用 ${fmtUSD(remDailyAd, 0)}` : "已超月度预算，注意控费"}</div>
            </div>
          </div>
        </div>
      </div>

      <!-- SECTION 1: 经营核心指标 -->
      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title"><span class="sec-num">1</span> 经营核心指标 — ${esc(v.label)}</h2>
            <div class="panel-sub">昨日口径为最新美西闭日 ${m.latest_closed_day}，环比对比前日 ${m.prev_closed_day}；本月累计为 2026-12-01 ~ ${m.latest_closed_day}（共 ${m.days_elapsed} 天）</div>
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            <span class="tag">${hasCustomTargets() ? "月度目标：自定义" : "月度目标：基准参考（右上角可改）"}</span>
          </div>
        </div>
        <div class="panel-body">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>核心指标</th>
                  <th class="num">昨日 (${m.latest_closed_day.slice(5)})</th>
                  <th class="num">环比 (vs ${m.prev_closed_day.slice(5)})</th>
                  <th class="num">本月累计 (MTD)</th>
                  <th class="num">月度目标</th>
                  <th class="num">达成率</th>
                  ${v.isCombined ? `<th>DELLA / BELLEZE 拆解 (MTD)</th>` : ""}
                </tr>
              </thead>
              <tbody>
                ${kpiRows
                  .map(
                    (r) => `<tr class="${r.highlight ? "row-highlight" : ""}">
                      <td>
                        <strong>${esc(r.name)}</strong>
                        ${r.sub ? `<div class="panel-sub" style="margin-top:1px;">${esc(r.sub)}</div>` : ""}
                      </td>
                      <td class="num"><strong>${r.yest}</strong></td>
                      <td class="num">${r.delta}</td>
                      <td class="num"><strong>${r.mtd}</strong></td>
                      <td class="num">${r.target}</td>
                      <td class="num">${renderAchCell(r.ach, r.achKind)}</td>
                      ${v.isCombined ? `<td class="mono" style="color:var(--ink-secondary);">${esc(r.split)}</td>` : ""}
                    </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          </div>

          ${
            v.isCombined
              ? `<div class="dual-compare-grid">
                  ${[
                    { key: "DELLA", obj: D, cls: "della", title: "DELLA 独立站 · HVAC / Mini Split", tg: getBrandTargets("DELLA") },
                    { key: "BELLEZE", obj: B, cls: "belleze", title: "BELLEZE 独立站 · 家具 / 壁炉", tg: getBrandTargets("BELLEZE") },
                  ]
                    .map(({ key, obj, cls, title, tg }) => {
                      const bm = obj.kpis.mtd;
                      const bAch = tg.net_sales ? (bm.net_sales / tg.net_sales) * 100 : 0;
                      return `<div class="brand-compare-card ${cls}" data-jump-brand="${key}">
                        <div class="bc-head">
                          <div>
                            <span class="brand-pill ${cls}">${key}</span>
                            <strong style="margin-left:6px;font-size:13.5px;">${title}</strong>
                          </div>
                          <span class="panel-sub">点击切入单品牌 →</span>
                        </div>
                        <div class="bc-stats">
                          <div class="kv-item"><span class="kv-label">本月净销 (${bAch.toFixed(1)}%)</span><span class="kv-val">${fmtUSD(bm.net_sales, 0)}</span></div>
                          <div class="kv-item"><span class="kv-label">广告花费</span><span class="kv-val">${fmtUSD(bm.ad_spend, 0)}</span></div>
                          <div class="kv-item"><span class="kv-label">广告后贡献利润</span><span class="kv-val" style="color:var(--positive);">${fmtUSD(bm.contrib_profit, 0)} (${fmtPct(bm.contrib_margin_pct, 1)})</span></div>
                          <div class="kv-item"><span class="kv-label">综合 MER / 保本</span><span class="kv-val">${fmtX(bm.mer)} / ${obj.profit.breakeven_mer}x</span></div>
                        </div>
                      </div>`;
                    })
                    .join("")}
                </div>`
              : ""
          }
        </div>
      </div>

      <!-- SECTION 2: 销售额增长与下滑归因 -->
      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title"><span class="sec-num">2</span> 销售额增长与下滑归因 — 7 大核心影响因素</h2>
            <div class="panel-sub">${
              state.attrWindow === "7d"
                ? "当前对比：近 7 日 (12/22–12/28) vs 前 7 日 (12/15–12/21) · 过滤单日偶发波动，准确锁定增长/下滑主因"
                : `当前对比：昨日 (${m.latest_closed_day}) vs 前日 (${m.prev_closed_day}) · 定位最新闭日突发波动`
            }</div>
          </div>
          <div class="mini-seg" id="attrWindowToggle">
            <button class="mini-seg-btn ${state.attrWindow === "7d" ? "active" : ""}" data-win="7d">近7日 vs 前7日</button>
            <button class="mini-seg-btn ${state.attrWindow === "daily" ? "active" : ""}" data-win="daily">昨日 vs 前日</button>
          </div>
        </div>
        <div class="panel-body">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>影响因素</th>
                  <th class="num">本期表现</th>
                  <th class="num">对比基准</th>
                  <th class="num">变化情况</th>
                  <th>驱动判定</th>
                  <th>量化明细${v.isCombined ? "（含双品牌拆解）" : ""}</th>
                  <th>优先排查人</th>
                </tr>
              </thead>
              <tbody>
                ${factors
                  .map((f) => {
                    const badge =
                      f.delta_type === "stock"
                        ? `<span class="delta ${f.current >= 95 ? "up" : "down"}">${f.current >= 95 ? "🟢" : "🔴"} ${fmtPct(f.current, 1)}</span>`
                        : f.delta_type === "pp"
                        ? deltaBadge(f.delta_pp, { type: "pp", digits: 2 })
                        : deltaBadge(f.delta_pct, { type: "pct", digits: 1 });
                    const splitPills =
                      v.isCombined && f.della_item && f.belleze_item
                        ? `<div style="margin-top:4px;display:flex;gap:6px;flex-wrap:wrap;">
                            <span class="brand-pill della">DELLA ${
                              f.delta_type === "pp"
                                ? (f.della_item.delta_pp !== null ? `${f.della_item.delta_pp > 0 ? "+" : ""}${f.della_item.delta_pp.toFixed(2)}pp` : "—")
                                : f.delta_type === "stock"
                                ? fmtPct(f.della_item.current, 0)
                                : f.della_item.delta_pct !== null
                                ? `${f.della_item.delta_pct > 0 ? "+" : ""}${f.della_item.delta_pct.toFixed(1)}%`
                                : "—"
                            }</span>
                            <span class="brand-pill belleze">BELLEZE ${
                              f.belleze_item.anomaly_flag
                                ? "埋点异常"
                                : f.delta_type === "pp"
                                ? (f.belleze_item.delta_pp !== null ? `${f.belleze_item.delta_pp > 0 ? "+" : ""}${f.belleze_item.delta_pp.toFixed(2)}pp` : "—")
                                : f.delta_type === "stock"
                                ? fmtPct(f.belleze_item.current, 0)
                                : f.belleze_item.delta_pct !== null
                                ? `${f.belleze_item.delta_pct > 0 ? "+" : ""}${f.belleze_item.delta_pct.toFixed(1)}%`
                                : "—"
                            }</span>
                          </div>`
                        : "";
                    return `<tr>
                      <td><strong>${esc(f.factor)}</strong></td>
                      <td class="num"><strong>${formatFactorVal(f, f.current)}</strong></td>
                      <td class="num">${formatFactorVal(f, f.previous)}</td>
                      <td class="num">${badge}</td>
                      <td>${factorVerdict(f)}</td>
                      <td>
                        <div style="font-size:12.5px;color:var(--ink-secondary);">${esc(f.detail)}</div>
                        ${splitPills}
                      </td>
                      <td><span class="tag">${esc(f.owner)}</span></td>
                    </tr>`;
                  })
                  .join("")}
              </tbody>
            </table>
          </div>
          <div class="disclaimer-note">
            💡 <strong>归因排查原则</strong>：这里的责任人是<strong>优先排查人</strong>，用于第一时间建立排查闭环；最终原因还需要结合渠道结构、产品结构和页面行为数据交叉验证。
          </div>
        </div>
      </div>

      <!-- SECTION 3: 团队异常预警中心 -->
      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title"><span class="sec-num">3</span> 团队异常预警中心（系统自动扫描 · 共 ${v.alerts.length} 项）</h2>
            <div class="panel-sub">每日闭日同步后自动筛选值得团队优先处理的经营、广告、商品、SEO 与库存异常；点击任意行展开真实证据明细表，状态可直接修改并保存</div>
          </div>
          <div class="pill-group" id="alertPrioPills">
            <button class="filter-pill ${state.alertPrioFilter === "ALL" ? "active" : ""}" data-prio="ALL">全部 (${v.alerts.length})</button>
            <button class="filter-pill ${state.alertPrioFilter === "P0" ? "active" : ""}" data-prio="P0">🔴 P0 (${p0Cnt})</button>
            <button class="filter-pill ${state.alertPrioFilter === "P1" ? "active" : ""}" data-prio="P1">🟠 P1 (${p1Cnt})</button>
            <button class="filter-pill ${state.alertPrioFilter === "P2" ? "active" : ""}" data-prio="P2">🟡 P2 (${p2Cnt})</button>
          </div>
        </div>
        <div class="panel-body">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:8px;">
            <div class="pill-group" id="alertOwnerPills">
              ${["ALL", "运营", "广告", "SEO"].map((ow) => `<button class="filter-pill ${state.alertOwnerFilter === ow ? "active" : ""}" data-owner="${ow}">${ow === "ALL" ? "全部负责人" : "负责人：" + ow}</button>`).join("")}
            </div>
            <span class="panel-sub">点击异常行可展开明细与行动建议</span>
          </div>

          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th style="width:76px;">优先级</th>
                  <th style="width:82px;">品牌</th>
                  <th>异常事项与量化证据</th>
                  <th style="width:110px;">负责人</th>
                  <th style="width:110px;">状态</th>
                  <th style="width:78px;text-align:right;">证据</th>
                </tr>
              </thead>
              <tbody>
                ${
                  filteredAlerts.length
                    ? filteredAlerts
                        .map((a) => {
                          const curSt = state.alertStatuses[a.id] || a.default_status;
                          const prioCls = a.priority === "P0" ? "p0" : a.priority === "P1" ? "p1" : "p2";
                          const prioDot = a.priority === "P0" ? "🔴" : a.priority === "P1" ? "🟠" : "🟡";
                          const isExp = Boolean(state.expandedAlerts[a.id]);
                          const bCls = a.brand === "DELLA" ? "della" : "belleze";
                          return `
                            <tr class="alert-main-row" data-alert-toggle="${esc(a.id)}" style="cursor:pointer;">
                              <td><span class="tag ${prioCls}">${prioDot} ${esc(a.priority)}</span></td>
                              <td><span class="brand-pill ${bCls}">${esc(a.brand)}</span></td>
                              <td>
                                <strong>${esc(a.title)}</strong>
                                <div class="panel-sub" style="margin-top:2px;">${esc(a.summary)}</div>
                              </td>
                              <td><span class="tag">${esc(a.owner)}</span></td>
                              <td onclick="event.stopPropagation();">
                                <select class="status-select ${statusClass(curSt)}" data-alert-status="${esc(a.id)}">
                                  ${statusOptions.map((opt) => `<option value="${opt}" ${curSt === opt ? "selected" : ""}>${opt}</option>`).join("")}
                                </select>
                              </td>
                              <td style="text-align:right;"><button type="button" class="btn btn-ghost btn-sm">${isExp ? "收起 ▴" : "明细 ▾"}</button></td>
                            </tr>
                            ${
                              isExp
                                ? `<tr class="alert-expand-row">
                                    <td colspan="6">
                                      <div class="alert-rec-box"><strong>⚡ 优先处置建议：</strong>${esc(a.recommendation)}</div>
                                      ${
                                        a.table_rows && a.table_rows.length
                                          ? `<div class="table-wrap"><table class="data-table">
                                              <thead><tr>${a.table_columns.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead>
                                              <tbody>${a.table_rows.map((row) => `<tr>${row.map((cell) => `<td>${esc(cell)}</td>`).join("")}</tr>`).join("")}</tbody>
                                            </table></div>`
                                          : ""
                                      }
                                    </td>
                                  </tr>`
                                : ""
                            }`;
                        })
                        .join("")
                    : `<tr><td colspan="6" class="empty-state">当前筛选条件下暂无异常项</td></tr>`
                }
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- Daily Executive Trend Chart -->
      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">12 月每日净销售额、广告花费、广告后贡献利润与综合 MER 走势</h2>
            <div class="panel-sub">美西闭日 2026-12-01 ~ ${m.latest_closed_day} · 虚线为盈亏平衡 MER 警戒线（${v.profit.breakeven_mer.toFixed(2)}x）</div>
          </div>
        </div>
        <div class="panel-body">
          <div id="chartDailyOverview" class="chart-box"></div>
        </div>
      </div>
    `;

    // Bind inline events
    $("btnInlineEditTarget")?.addEventListener("click", openTargetsDrawer);
    $("attrWindowToggle")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-win]");
      if (!btn || btn.dataset.win === state.attrWindow) return;
      state.attrWindow = btn.dataset.win;
      renderOverview();
    });
    $("alertPrioPills")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-prio]");
      if (!btn) return;
      state.alertPrioFilter = btn.dataset.prio;
      renderOverview();
    });
    $("alertOwnerPills")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-owner]");
      if (!btn) return;
      state.alertOwnerFilter = btn.dataset.owner;
      renderOverview();
    });
    document.querySelectorAll("[data-jump-brand]").forEach((el) => {
      el.addEventListener("click", () => switchBrand(el.dataset.jumpBrand));
    });
    document.querySelectorAll("[data-alert-toggle]").forEach((tr) => {
      tr.addEventListener("click", () => {
        const id = tr.dataset.alertToggle;
        state.expandedAlerts[id] = !state.expandedAlerts[id];
        renderOverview();
      });
    });
    document.querySelectorAll("[data-alert-status]").forEach((sel) => {
      sel.addEventListener("change", () => {
        const id = sel.dataset.alertStatus;
        state.alertStatuses[id] = sel.value;
        try { localStorage.setItem(ALERT_STATUS_KEY, JSON.stringify(state.alertStatuses)); } catch {}
        renderHeaderMeta();
        renderOverview();
        showToast(`异常状态已更新为「${sel.value}」`);
      });
    });

    // Mount Daily Trend Chart (Dec 1..28)
    const decDays = v.daily.filter((r) => r.day >= "2026-12-01");
    const pal = palette();
    mountChart("chartDailyOverview", {
      tooltip: { trigger: "axis" },
      legend: { data: ["净销售额 ($)", "广告花费 ($)", "广告后贡献利润 ($)", "综合 MER (x)"], textStyle: { color: pal.text }, bottom: 0 },
      grid: { left: 58, right: 56, top: 36, bottom: 44 },
      xAxis: { type: "category", data: decDays.map((r) => r.day.slice(5)), axisLabel: { color: pal.text } },
      yAxis: [
        { type: "value", name: "USD ($)", nameTextStyle: { color: pal.muted }, axisLabel: { color: pal.text, formatter: (val) => (Math.abs(val) >= 1000 ? (val / 1000).toFixed(0) + "k" : val) }, splitLine: { lineStyle: { color: pal.grid } } },
        { type: "value", name: "MER (x)", nameTextStyle: { color: pal.muted }, axisLabel: { color: pal.text, formatter: (val) => val.toFixed(1) + "x" }, splitLine: { show: false } },
      ],
      series: [
        { name: "净销售额 ($)", type: "bar", data: decDays.map((r) => Number(r.net_sales.toFixed(0))), itemStyle: { color: pal.cobalt, borderRadius: [3, 3, 0, 0] }, barMaxWidth: 16 },
        { name: "广告花费 ($)", type: "bar", data: decDays.map((r) => Number(r.ad_spend.toFixed(0))), itemStyle: { color: pal.amber, borderRadius: [3, 3, 0, 0] }, barMaxWidth: 12 },
        { name: "广告后贡献利润 ($)", type: "line", smooth: true, data: decDays.map((r) => Number(r.contrib_profit.toFixed(0))), itemStyle: { color: pal.green }, lineStyle: { width: 2.5 } },
        {
          name: "综合 MER (x)",
          type: "line",
          yAxisIndex: 1,
          smooth: true,
          data: decDays.map((r) => (r.mer !== null ? Number(r.mer.toFixed(2)) : null)),
          itemStyle: { color: pal.violet },
          lineStyle: { width: 2, type: "dashed" },
          markLine: {
            silent: true,
            symbol: "none",
            data: [{ yAxis: v.profit.breakeven_mer, name: "保本线" }],
            lineStyle: { color: pal.red, type: "dotted", width: 1.5 },
            label: { position: "insideEndTop", formatter: `保本线 ${v.profit.breakeven_mer.toFixed(2)}x`, color: pal.red, fontSize: 11, fontWeight: 600 },
          },
        },
      ],
    });
  }

  // ---------- TAB 2: 广告与归因 ----------
  function renderAdsTab() {
    const v = getActiveView();
    const mtd = v.kpis.mtd;
    const camps = state.campOnlyBad ? v.campaigns.below_breakeven_7d : v.campaigns.campaigns_7d;

    $("tab-ads").innerHTML = `
      <div class="kpi-grid-4">
        <div class="kpi-card">
          <div class="kpi-label"><span>本月全渠道广告花费</span></div>
          <div class="kpi-value">${fmtUSD(mtd.ad_spend, 0)}</div>
          <div class="kpi-sub">Google ${fmtUSD(mtd.google_spend, 0)} · Meta ${fmtUSD(mtd.meta_spend, 0)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label"><span>本月综合 MER vs 保本线</span></div>
          <div class="kpi-value">${fmtX(mtd.mer)}</div>
          <div class="kpi-sub">保本线 ${fmtX(v.profit.breakeven_mer)} · Bing ${fmtUSD(mtd.bing_spend, 0)}${mtd.pinterest_spend ? ` · Pin ${fmtUSD(mtd.pinterest_spend, 0)}` : ""}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label"><span>低于保本线广告系列 (7日)</span></div>
          <div class="kpi-value" style="color:var(--critical);">${v.campaigns.below_breakeven_7d.length} 个</div>
          <div class="kpi-sub">7日合计消耗 ${fmtUSD(v.campaigns.below_be_spend_7d, 0)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label"><span>Attribuly 自然搜索归因占比</span></div>
          <div class="kpi-value">${fmtPct(mtd.organic_share_pct, 1)}</div>
          <div class="kpi-sub">Organic 归因额 ${fmtUSD(mtd.organic_revenue, 0)}</div>
        </div>
      </div>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-header">
            <div><h2 class="panel-title">12 月平台广告花费结构（官方账单口径）</h2><div class="panel-sub">Google / Meta 双户 / Bing / Pinterest 实测消耗</div></div>
          </div>
          <div class="panel-body"><div id="chartAdsMix" class="chart-box-sm"></div></div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <div><h2 class="panel-title">Attribuly 全渠道归因收入结构（12/1–12/28）</h2><div class="panel-sub">末次点击归因收入与官方广告花费对账</div></div>
          </div>
          <div class="panel-body">
            <div class="table-wrap" style="max-height:255px;overflow-y:auto;">
              <table class="data-table">
                <thead><tr><th>渠道</th><th class="num">归因收入</th><th class="num">占比</th><th class="num">订单</th><th class="num">官方花费</th><th class="num">对账 ROAS</th></tr></thead>
                <tbody>
                  ${v.attribuly_mtd.channels
                    .slice(0, 12)
                    .map((c) => {
                      const sh = v.attribuly_mtd.total_revenue ? (c.revenue / v.attribuly_mtd.total_revenue) * 100 : 0;
                      return `<tr>
                        <td><strong>${esc(c.channel)}</strong></td>
                        <td class="num">${fmtUSD(c.revenue, 0)}</td>
                        <td class="num">${sh.toFixed(1)}%</td>
                        <td class="num">${fmtInt(c.orders)}</td>
                        <td class="num">${c.spend !== null ? fmtUSD(c.spend, 0) : "—"}</td>
                        <td class="num">${c.roas !== null ? fmtX(c.roas) : "—"}</td>
                      </tr>`;
                    })
                    .join("")}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">近 7 日各平台广告系列 ROAS 盈亏排查表（12/22–12/28）</h2>
            <div class="panel-sub">标红项为花费 ≥ $200 且平台 ROAS 低于品牌保本线（DELLA 3.74x / BELLEZE 3.32x）的优先优化系列</div>
          </div>
          <label class="checkbox-row" style="margin:0;">
            <input type="checkbox" id="chkOnlyBadCamp" ${state.campOnlyBad ? "checked" : ""} />
            <span>仅看低于盈亏平衡线 (${v.campaigns.below_breakeven_7d.length})</span>
          </label>
        </div>
        <div class="panel-body">
          <div class="table-wrap" style="max-height:420px;overflow-y:auto;">
            <table class="data-table">
              <thead>
                <tr>
                  ${v.isCombined ? `<th>品牌</th>` : ""}
                  <th>平台</th>
                  <th>广告系列</th>
                  <th class="num">近7日花费</th>
                  <th class="num">平台转化额</th>
                  <th class="num">ROAS</th>
                  <th class="num">点击</th>
                  <th>盈亏状态</th>
                </tr>
              </thead>
              <tbody>
                ${camps
                  .map((c) => {
                    const bad = c.spend_7d >= 200 && c.below_breakeven;
                    const br = c.brand || state.brand;
                    return `<tr>
                      ${v.isCombined ? `<td><span class="brand-pill ${br === "DELLA" ? "della" : "belleze"}">${br}</span></td>` : ""}
                      <td><span class="tag">${esc(c.platform)}</span></td>
                      <td class="cell-trunc" title="${esc(c.campaign)}"><strong>${esc(c.campaign)}</strong></td>
                      <td class="num">${fmtUSD(c.spend_7d, 0)}</td>
                      <td class="num">${fmtUSD(c.revenue_7d, 0)}</td>
                      <td class="num"><span class="tag ${bad ? "bad" : c.roas_7d >= c.breakeven_mer ? "ok" : ""}">${fmtX(c.roas_7d)}</span></td>
                      <td class="num">${fmtInt(c.clicks_7d)}</td>
                      <td>${bad ? `<span class="tag bad">🔴 低于保本线 (${c.breakeven_mer}x)</span>` : c.roas_7d >= c.breakeven_mer ? `<span class="tag ok">🟢 盈利</span>` : `<span class="tag warn">🟡 观察</span>`}</td>
                    </tr>`;
                  })
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    $("chkOnlyBadCamp")?.addEventListener("change", (e) => {
      state.campOnlyBad = e.target.checked;
      renderAdsTab();
    });

    const pal = palette();
    const pieData = [
      { name: "Google Ads", value: Number(mtd.google_spend.toFixed(0)) },
      { name: "Meta Ads (双户)", value: Number(mtd.meta_spend.toFixed(0)) },
      { name: "Bing Ads", value: Number(mtd.bing_spend.toFixed(0)) },
    ];
    if (mtd.pinterest_spend > 0) pieData.push({ name: "Pinterest Ads", value: Number(mtd.pinterest_spend.toFixed(0)) });

    mountChart("chartAdsMix", {
      tooltip: { trigger: "item", formatter: "{b}: ${c} ({d}%)" },
      legend: { bottom: 0, textStyle: { color: pal.text } },
      series: [{
        type: "pie",
        radius: ["45%", "72%"],
        center: ["50%", "44%"],
        label: { color: pal.text, formatter: "{b}\n{d}%" },
        data: pieData,
        color: [pal.cobalt, pal.violet, pal.teal, pal.amber],
      }],
    });
  }

  // ---------- TAB 3: 漏斗与结账健康 ----------
  function renderFunnelTab() {
    const v = getActiveView();
    const D = state.raw.brands.DELLA;
    const B = state.raw.brands.BELLEZE;
    const decDays = v.daily.filter((r) => r.day >= "2026-12-01");
    const chkDaily = D.checkout_health.daily || [];

    const ga4Rows = v.isCombined
      ? [...D.ga4_channels_7d.map((r) => ({ ...r, brand: "DELLA" })), ...B.ga4_channels_7d.map((r) => ({ ...r, brand: "BELLEZE" }))]
          .sort((a, b) => b.sessions - a.sessions)
      : v.ga4_channels_7d;

    const pdpRows = v.isCombined
      ? [...D.ga4_pdp_atc_7d.map((r) => ({ ...r, brand: "DELLA" })), ...B.ga4_pdp_atc_7d.map((r) => ({ ...r, brand: "BELLEZE" }))]
          .sort((a, b) => b.atc_events - a.atc_events)
      : v.ga4_pdp_atc_7d;

    $("tab-funnel").innerHTML = `
      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">12 月每日流量、加购率与转化率走势 — ${esc(v.label)}</h2>
            <div class="panel-sub">联动追踪 GA4 会话数、加购会话率 (%) 与网站转化率 (%)</div>
          </div>
        </div>
        <div class="panel-body"><div id="chartFunnelDaily" class="chart-box"></div></div>
      </div>

      ${
        state.brand !== "BELLEZE"
          ? `<div class="panel">
              <div class="panel-header">
                <div>
                  <h2 class="panel-title">DELLA Shopify 支付失败率与弃单健康监控（近 14 闭日）</h2>
                  <div class="panel-sub">12-27（失败率 33.3%，8/32 失败）与 12-28（失败率 14.3%，7/32 失败）为重点 P0 排查日</div>
                </div>
              </div>
              <div class="panel-body">
                <div class="table-wrap">
                  <table class="data-table">
                    <thead>
                      <tr><th>日期</th><th class="num">订单</th><th class="num">结账会话→完成</th><th class="num">Shopify结账完成率</th><th class="num">线上支付失败率</th><th class="num">支付失败/尝试</th><th class="num">未恢复弃单金额</th></tr>
                    </thead>
                    <tbody>
                      ${chkDaily
                        .slice()
                        .reverse()
                        .map((r) => {
                          const bad = r.online_pay_fail_pct >= 12 || r.order_pay_failures >= 4;
                          return `<tr class="${bad ? "row-highlight" : ""}">
                            <td class="mono"><strong>${r.day}</strong></td>
                            <td class="num">${r.orders}</td>
                            <td class="num">${r.checkout_sessions} → ${r.completed_sessions}</td>
                            <td class="num">${fmtPct(r.checkout_completion_pct, 1)}</td>
                            <td class="num"><span class="tag ${bad ? "bad" : r.online_pay_fail_pct > 5 ? "warn" : "ok"}">${fmtPct(r.online_pay_fail_pct, 1)}</span></td>
                            <td class="num">${r.order_pay_failures} / ${r.order_pay_attempts}</td>
                            <td class="num">${fmtUSD(r.abandoned_value, 0)} (${r.abandoned_count}单)</td>
                          </tr>`;
                        })
                        .join("")}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>`
          : ""
      }

      <div class="grid-2">
        <div class="panel">
          <div class="panel-header"><div><h2 class="panel-title">近 7 日 GA4 渠道流量与互动质量</h2></div></div>
          <div class="panel-body">
            <div class="table-wrap" style="max-height:320px;overflow-y:auto;">
              <table class="data-table">
                <thead><tr>${v.isCombined ? "<th>品牌</th>" : ""}<th>渠道</th><th class="num">会话</th><th class="num">互动率</th><th class="num">加购</th><th class="num">购买</th></tr></thead>
                <tbody>
                  ${ga4Rows
                    .slice(0, 18)
                    .map(
                      (r) => `<tr>
                        ${v.isCombined ? `<td><span class="brand-pill ${r.brand === "DELLA" ? "della" : "belleze"}">${r.brand}</span></td>` : ""}
                        <td><strong>${esc(r.channel)}</strong></td>
                        <td class="num">${fmtInt(r.sessions)}</td>
                        <td class="num">${fmtPct(r.engagement_rate_pct, 1)}</td>
                        <td class="num">${fmtInt(r.atc)}</td>
                        <td class="num">${fmtInt(r.purchases)}</td>
                      </tr>`
                    )
                    .join("")}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header"><div><h2 class="panel-title">近 7 日商品页 (/products/) 加购热度 Top 20</h2></div></div>
          <div class="panel-body">
            <div class="table-wrap" style="max-height:320px;overflow-y:auto;">
              <table class="data-table">
                <thead><tr>${v.isCombined ? "<th>品牌</th>" : ""}<th>商品页路径</th><th class="num">加购事件</th></tr></thead>
                <tbody>
                  ${pdpRows
                    .slice(0, 20)
                    .map(
                      (r) => `<tr>
                        ${v.isCombined ? `<td><span class="brand-pill ${r.brand === "DELLA" ? "della" : "belleze"}">${r.brand}</span></td>` : ""}
                        <td class="cell-trunc mono" title="${esc(r.page_path)}">${esc(r.page_path)}</td>
                        <td class="num"><strong>${fmtInt(r.atc_events)}</strong></td>
                      </tr>`
                    )
                    .join("")}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    `;

    const pal = palette();
    mountChart("chartFunnelDaily", {
      tooltip: { trigger: "axis" },
      legend: { data: ["GA4 会话", "加购率 (%)", "网站转化率 (%)"], textStyle: { color: pal.text }, bottom: 0 },
      grid: { left: 54, right: 54, top: 20, bottom: 44 },
      xAxis: { type: "category", data: decDays.map((r) => r.day.slice(5)), axisLabel: { color: pal.text } },
      yAxis: [
        { type: "value", name: "会话", axisLabel: { color: pal.text }, splitLine: { lineStyle: { color: pal.grid } } },
        { type: "value", name: "%", axisLabel: { color: pal.text, formatter: "{value}%" }, splitLine: { show: false } },
      ],
      series: [
        { name: "GA4 会话", type: "bar", data: decDays.map((r) => r.sessions), itemStyle: { color: pal.cobalt, opacity: 0.35, borderRadius: [3, 3, 0, 0] } },
        { name: "加购率 (%)", type: "line", yAxisIndex: 1, smooth: true, data: decDays.map((r) => Number(r.atc_rate_pct.toFixed(2))), itemStyle: { color: pal.amber }, lineStyle: { width: 2.5 } },
        { name: "网站转化率 (%)", type: "line", yAxisIndex: 1, smooth: true, data: decDays.map((r) => Number(r.cvr_pct.toFixed(2))), itemStyle: { color: pal.green }, lineStyle: { width: 2.5 } },
      ],
    });
  }

  // ---------- TAB 4: SEO 自然搜索 ----------
  function renderSeoTab() {
    const v = getActiveView();
    const D = state.raw.brands.DELLA;
    const B = state.raw.brands.BELLEZE;
    const decGsc = v.daily.filter((r) => r.day >= "2026-12-01" && r.gsc_clicks !== null);

    const drops = v.isCombined
      ? [...D.seo.rank_drops.map((r) => ({ ...r, brand: "DELLA" })), ...B.seo.rank_drops.map((r) => ({ ...r, brand: "BELLEZE" }))]
          .sort((a, b) => Number(b.off_page_1) - Number(a.off_page_1) || b.impressions - a.impressions)
      : v.seo.rank_drops;

    const pages = v.isCombined
      ? [...D.seo.low_ctr_pages.map((r) => ({ ...r, brand: "DELLA" })), ...B.seo.low_ctr_pages.map((r) => ({ ...r, brand: "BELLEZE" }))]
          .sort((a, b) => b.impressions - a.impressions)
      : v.seo.low_ctr_pages;

    $("tab-seo").innerHTML = `
      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">12 月 Google Search Console 每日自然点击与曝光趋势</h2>
            <div class="panel-sub">GSC 终版闭日水位 2026-12-27（12-28 为暂定值）</div>
          </div>
        </div>
        <div class="panel-body"><div id="chartSeoDaily" class="chart-box-sm"></div></div>
      </div>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">核心非品牌关键词排名下滑 / 掉出首页预警（${drops.length} 词）</h2>
              <div class="panel-sub">DELLA：近7日 vs 前7日（美国）；BELLEZE：12月 vs 11月</div>
            </div>
          </div>
          <div class="panel-body">
            <div class="table-wrap" style="max-height:380px;overflow-y:auto;">
              <table class="data-table">
                <thead><tr>${v.isCombined ? "<th>品牌</th>" : ""}<th>非品牌关键词</th><th class="num">上期→本期均位</th><th class="num">曝光</th><th class="num">点击</th><th>状态</th></tr></thead>
                <tbody>
                  ${drops
                    .slice(0, 25)
                    .map(
                      (r) => `<tr>
                        ${v.isCombined ? `<td><span class="brand-pill ${r.brand === "DELLA" ? "della" : "belleze"}">${r.brand}</span></td>` : ""}
                        <td><strong>${esc(r.query)}</strong></td>
                        <td class="num mono">${r.prev_pos.toFixed(1)} → <strong>${r.cur_pos.toFixed(1)}</strong></td>
                        <td class="num">${fmtInt(r.impressions)}</td>
                        <td class="num">${fmtInt(r.clicks)}</td>
                        <td>${r.off_page_1 ? `<span class="tag bad">掉出首页</span>` : `<span class="tag warn">↓${r.pos_delta.toFixed(1)}位</span>`}</td>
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
              <h2 class="panel-title">高曝光低点击（≥3k曝光 &amp; CTR&lt;1%）自然搜索页面</h2>
              <div class="panel-sub">优先优化排名 Top 15 但 CTR 偏低的集合页/导购页 Title 与 Description</div>
            </div>
          </div>
          <div class="panel-body">
            <div class="table-wrap" style="max-height:380px;overflow-y:auto;">
              <table class="data-table">
                <thead><tr>${v.isCombined ? "<th>品牌</th>" : ""}<th>页面路径</th><th class="num">12月曝光</th><th class="num">点击</th><th class="num">CTR</th><th class="num">均位</th></tr></thead>
                <tbody>
                  ${pages
                    .slice(0, 25)
                    .map(
                      (p) => `<tr>
                        ${v.isCombined ? `<td><span class="brand-pill ${p.brand === "DELLA" ? "della" : "belleze"}">${p.brand}</span></td>` : ""}
                        <td class="cell-trunc mono" title="${esc(p.page_url)}">${esc(p.path)}</td>
                        <td class="num"><strong>${fmtInt(p.impressions)}</strong></td>
                        <td class="num">${fmtInt(p.clicks)}</td>
                        <td class="num"><span class="tag warn">${fmtPct(p.ctr_pct, 2)}</span></td>
                        <td class="num">${p.position.toFixed(1)}</td>
                      </tr>`
                    )
                    .join("")}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    `;

    const pal = palette();
    mountChart("chartSeoDaily", {
      tooltip: { trigger: "axis" },
      legend: { data: ["GSC 自然点击", "GSC 自然曝光"], textStyle: { color: pal.text }, bottom: 0 },
      grid: { left: 54, right: 64, top: 20, bottom: 40 },
      xAxis: { type: "category", data: decGsc.map((r) => r.day.slice(5)), axisLabel: { color: pal.text } },
      yAxis: [
        { type: "value", name: "点击", axisLabel: { color: pal.text }, splitLine: { lineStyle: { color: pal.grid } } },
        { type: "value", name: "曝光", axisLabel: { color: pal.text, formatter: (val) => (val >= 1000 ? (val / 1000).toFixed(0) + "k" : val) }, splitLine: { show: false } },
      ],
      series: [
        { name: "GSC 自然点击", type: "line", smooth: true, data: decGsc.map((r) => r.gsc_clicks), itemStyle: { color: pal.green }, lineStyle: { width: 2.5 } },
        { name: "GSC 自然曝光", type: "bar", yAxisIndex: 1, data: decGsc.map((r) => r.gsc_impressions), itemStyle: { color: pal.cobalt, opacity: 0.28 } },
      ],
    });
  }

  // ---------- TAB 2: 商品经营矩阵 (全员共用 · 周例会核心) ----------
  function renderProductsTab() {
    const v = getActiveView();
    const D = state.raw.brands.DELLA;
    const B = state.raw.brands.BELLEZE;
    const pm = state.raw.product_matrix || { playbook: [], items: [] };
    const playbook = pm.playbook || [];
    const pbMap = {};
    playbook.forEach((p) => { pbMap[p.code] = p; });

    const brandItems = (pm.items || []).filter((it) => state.brand === "ALL" || it.brand === state.brand);
    const countsByStrat = {};
    brandItems.forEach((it) => { countsByStrat[it.strategy_code] = (countsByStrat[it.strategy_code] || 0) + 1; });

    const q = (state.prodSearch || "").trim().toLowerCase();
    let filtered = brandItems.filter((it) => {
      if (state.prodStrategyFilter !== "ALL" && it.strategy_code !== state.prodStrategyFilter) return false;
      if (q && !it.sku.toLowerCase().includes(q) && !it.title.toLowerCase().includes(q) && !(it.category || "").toLowerCase().includes(q)) return false;
      return true;
    });

    const sortKey = state.prodSort || "mtd_sales";
    filtered = filtered.slice().sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      if (sortKey === "dos_days") {
        return (av ?? 99999) - (bv ?? 99999);
      }
      return (bv ?? -999999) - (av ?? -999999);
    });

    const activePb = state.prodStrategyFilter !== "ALL" ? pbMap[state.prodStrategyFilter] : null;
    const catRows = v.isCombined
      ? [...D.profit.categories.map((r) => ({ ...r, brand: "DELLA" })), ...B.profit.categories.map((r) => ({ ...r, brand: "BELLEZE" }))]
          .sort((a, b) => b.net_sales - a.net_sales)
      : v.profit.categories;

    const top5Strategies = playbook.filter((p) => p.code !== "core_steady");

    $("tab-products").innerHTML = `
      <!-- Cross-Functional Strategy Playbook Matrix -->
      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">全员共用商品经营矩阵与跨岗位协同策略（周例会核心 · ${esc(v.label)}）</h2>
            <div class="panel-sub">同一张商品经营表自动分层为五大策略类型；点击任意卡片筛选对应 SKU 并生成「广告 / 运营 / SEO」本周协同执行动作</div>
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            ${state.prodStrategyFilter !== "ALL" ? `<button class="btn btn-sm" id="btnClearStratFilter">显示全部 (${brandItems.length})</button>` : ""}
            <button class="btn btn-sm" id="btnExportProductCsv">导出商品经营表 (CSV)</button>
          </div>
        </div>
        <div class="panel-body">
          <div class="strategy-cards" id="strategyCardGroup">
            ${top5Strategies
              .map((pb) => {
                const cnt = countsByStrat[pb.code] || 0;
                const active = state.prodStrategyFilter === pb.code;
                return `<div class="strat-card ${active ? "active" : ""}" data-strat="${pb.code}">
                  <div class="strat-head">
                    <span class="tag ${pb.badge_cls}">${esc(pb.label)}</span>
                    <span class="strat-count">${cnt}</span>
                  </div>
                  <div class="strat-actions">
                    <div><strong>广告：</strong>${esc(pb.ads_action.split("（")[0])}</div>
                    <div><strong>运营：</strong>${esc(pb.ops_action.split("（")[0])}</div>
                    <div><strong>SEO：</strong>${esc(pb.seo_action.split("（")[0])}</div>
                  </div>
                </div>`;
              })
              .join("")}
          </div>

          ${
            activePb
              ? `<div class="playbook-banner">
                  <div><strong>🎯 广告协同动作</strong><div style="margin-top:3px;">${esc(activePb.ads_action)}</div></div>
                  <div><strong>🛒 运营协同动作</strong><div style="margin-top:3px;">${esc(activePb.ops_action)}</div></div>
                  <div><strong>🔍 SEO 协同动作</strong><div style="margin-top:3px;">${esc(activePb.seo_action)}</div></div>
                </div>`
              : ""
          }

          <div class="toolbar-row">
            <div class="pill-group" id="prodStratPills">
              <button class="filter-pill ${state.prodStrategyFilter === "ALL" ? "active" : ""}" data-strat="ALL">全部商品 (${brandItems.length})</button>
              ${playbook
                .map(
                  (pb) =>
                    `<button class="filter-pill ${state.prodStrategyFilter === pb.code ? "active" : ""}" data-strat="${pb.code}">${esc(pb.short)} (${countsByStrat[pb.code] || 0})</button>`
                )
                .join("")}
            </div>
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
              <input id="prodSearchInput" class="input" style="width:220px;padding:6px 10px;" placeholder="搜索 SKU / 商品名 / 品类..." value="${esc(state.prodSearch || "")}" />
              <select id="prodSortSelect" class="input" style="width:165px;padding:6px 10px;">
                <option value="mtd_sales" ${sortKey === "mtd_sales" ? "selected" : ""}>按 12月销售额 降序</option>
                <option value="profit_margin_pct" ${sortKey === "profit_margin_pct" ? "selected" : ""}>按 贡献利润率 降序</option>
                <option value="ad_spend" ${sortKey === "ad_spend" ? "selected" : ""}>按 广告花费 降序</option>
                <option value="roas" ${sortKey === "roas" ? "selected" : ""}>按 ROAS 降序</option>
                <option value="seo_clicks" ${sortKey === "seo_clicks" ? "selected" : ""}>按 SEO 流量降序</option>
                <option value="cvr_pct" ${sortKey === "cvr_pct" ? "selected" : ""}>按 转化率 降序</option>
                <option value="dos_days" ${sortKey === "dos_days" ? "selected" : ""}>按 库存天数 升序(防断货)</option>
              </select>
            </div>
          </div>

          <div class="table-wrap" style="max-height:520px;overflow-y:auto;">
            <table class="data-table">
              <thead>
                <tr>
                  <th>商品（SKU / 名称）</th>
                  <th class="num">销售额 (MTD)</th>
                  <th class="num">贡献利润率</th>
                  <th class="num">广告花费</th>
                  <th class="num">ROAS</th>
                  <th class="num">SEO 流量</th>
                  <th class="num">转化率</th>
                  <th class="num">库存天数 (DOS)</th>
                  <th>商品策略 &amp; 跨岗协同</th>
                </tr>
              </thead>
              <tbody>
                ${
                  filtered.length
                    ? filtered
                        .map((r) => {
                          const pb = pbMap[r.strategy_code] || { label: "核心主力", badge_cls: "neutral", ads_action: "", ops_action: "", seo_action: "" };
                          const dosLabel =
                            r.dos_days === null || r.dos_days === undefined
                              ? "—"
                              : r.dos_days === 0
                              ? `<span class="tag bad">0天 (缺货)</span>`
                              : r.dos_days <= 45
                              ? `<span class="tag bad">${r.dos_days}天 (${fmtInt(r.available)}件)</span>`
                              : r.dos_days >= 365
                              ? `<span class="tag warn">&gt;365天 (${fmtInt(r.available)}件)</span>`
                              : `${r.dos_days}天 <span class="panel-sub">(${fmtInt(r.available)}件)</span>`;
                          const mCls = r.profit_margin_pct < 0 ? "bad" : r.profit_margin_pct >= 12 ? "ok" : r.profit_margin_pct < 6 ? "warn" : "";
                          return `<tr>
                            <td style="min-width:240px;">
                              <div style="display:flex;align-items:center;gap:6px;">
                                ${v.isCombined ? `<span class="brand-pill ${r.brand === "DELLA" ? "della" : "belleze"}">${r.brand}</span>` : ""}
                                <span class="mono"><strong>${esc(r.sku)}</strong></span>
                              </div>
                              <div class="cell-trunc panel-sub" style="max-width:270px;" title="${esc(r.title)}">${esc(r.title)}</div>
                            </td>
                            <td class="num">
                              <strong>${fmtUSD(r.mtd_sales, 0)}</strong>
                              <div class="panel-sub">${fmtInt(r.mtd_units)} 件</div>
                            </td>
                            <td class="num">
                              <span class="tag ${mCls}">${r.profit_margin_pct !== null ? fmtPct(r.profit_margin_pct, 1) : "—"}</span>
                              <div class="panel-sub">${esc(r.margin_basis)}</div>
                            </td>
                            <td class="num">
                              ${r.ad_spend > 0 ? fmtUSD(r.ad_spend, 0) : "—"}
                              ${r.ad_spend > 0 ? `<div class="panel-sub">${r.ad_days}日 · ${fmtInt(r.ad_clicks)}击</div>` : ""}
                            </td>
                            <td class="num">${r.roas !== null ? `<span class="tag ${r.roas >= 3.7 ? "ok" : r.roas < 2.2 ? "bad" : "warn"}">${fmtX(r.roas)}</span>` : "—"}</td>
                            <td class="num">
                              ${r.seo_clicks > 0 ? `<strong>${fmtInt(r.seo_clicks)}</strong> 击` : "0 击"}
                              ${r.seo_impressions > 0 ? `<div class="panel-sub">${fmtInt(r.seo_impressions)} 曝</div>` : ""}
                            </td>
                            <td class="num">
                              ${r.cvr_pct !== null ? `<strong>${fmtPct(r.cvr_pct, 2)}</strong>` : "—"}
                              <div class="panel-sub">${esc(r.cvr_basis)}</div>
                            </td>
                            <td class="num">${dosLabel}</td>
                            <td style="min-width:190px;">
                              <span class="tag ${pb.badge_cls}">${esc(pb.label)}</span>
                              <div class="panel-sub" style="margin-top:3px;">广:${esc((pb.ads_action || "").split("（")[0])} · 运:${esc((pb.ops_action || "").split("（")[0])}</div>
                            </td>
                          </tr>`;
                        })
                        .join("")
                    : `<tr><td colspan="9" class="empty-state">当前筛选条件下暂无匹配商品</td></tr>`
                }
              </tbody>
            </table>
          </div>
          <div class="disclaimer-note">
            📌 <strong>口径说明</strong>：销售额与件数为 2026-12-01~12-28 Shopify 原生净销；贡献利润率优先取 12 月 MSKU 成本表 SKU 实测（无单 SKU 账行时取同月 Shopify 品类实测）；Google Shopping 花费 DELLA 为近 14 日、BELLEZE 为近 28 日；库存天数 (DOS) = Sage 实时全仓 Qty_Available ÷ 本月 Shopify 日均销量（因 Sage 库存与 Amazon/Wayfair 共享，高销主力不会误判为清仓滞销品）。
          </div>
        </div>
      </div>

      <!-- Category P&L + H2 Monthly Trend -->
      <div class="grid-2">
        <div class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">12 月品类 P&amp;L 盈利结构（MSKU 成本表 Shopify 渠道）</h2>
              <div class="panel-sub">截至 2026-12-29 账面净额与广告后净利润，亏损品类标红警示</div>
            </div>
          </div>
          <div class="panel-body">
            <div class="table-wrap" style="max-height:360px;overflow-y:auto;">
              <table class="data-table">
                <thead><tr>${v.isCombined ? "<th>品牌</th>" : ""}<th>品类</th><th class="num">账面净销</th><th class="num">净利润</th><th class="num">净利率</th><th class="num">件数</th></tr></thead>
                <tbody>
                  ${catRows
                    .map(
                      (c) => `<tr>
                        ${v.isCombined ? `<td><span class="brand-pill ${c.brand === "DELLA" ? "della" : "belleze"}">${c.brand}</span></td>` : ""}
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

        <div class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">2026 下半年月度营收、广告花费与 MER 趋势（7–12 月）</h2>
              <div class="panel-sub">12 月为截至 12-28 的 MTD 数据</div>
            </div>
          </div>
          <div class="panel-body">
            <div id="chartMonthlyH2" class="chart-box-sm" style="margin-bottom:12px;"></div>
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>月份</th><th class="num">净销售额</th><th class="num">订单</th><th class="num">总广告花费</th><th class="num">MER</th><th class="num">GSC 点击</th></tr></thead>
                <tbody>
                  ${v.monthly
                    .slice()
                    .reverse()
                    .map(
                      (m) => `<tr>
                        <td class="mono"><strong>${m.month}</strong></td>
                        <td class="num"><strong>${fmtUSD(m.net_sales, 0)}</strong></td>
                        <td class="num">${fmtInt(m.orders)}</td>
                        <td class="num">${fmtUSD(m.total_ad_spend, 0)}</td>
                        <td class="num"><strong>${fmtX(m.mer)}</strong></td>
                        <td class="num">${fmtInt(m.gsc_clicks)}</td>
                      </tr>`
                    )
                    .join("")}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    `;

    // Bind Product Matrix events
    const setStrat = (code) => {
      state.prodStrategyFilter = state.prodStrategyFilter === code && code !== "ALL" ? "ALL" : code;
      renderProductsTab();
    };
    $("strategyCardGroup")?.addEventListener("click", (e) => {
      const card = e.target.closest("[data-strat]");
      if (card) setStrat(card.dataset.strat);
    });
    $("prodStratPills")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-strat]");
      if (btn) {
        state.prodStrategyFilter = btn.dataset.strat;
        renderProductsTab();
      }
    });
    $("btnClearStratFilter")?.addEventListener("click", () => {
      state.prodStrategyFilter = "ALL";
      renderProductsTab();
    });
    $("prodSearchInput")?.addEventListener("input", (e) => {
      state.prodSearch = e.target.value;
      renderProductsTab();
      const inp = $("prodSearchInput");
      if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    });
    $("prodSortSelect")?.addEventListener("change", (e) => {
      state.prodSort = e.target.value;
      renderProductsTab();
    });
    $("btnExportProductCsv")?.addEventListener("click", () => {
      const hdr = ["品牌", "SKU", "商品名称", "12月销售额USD", "12月件数", "贡献利润率%", "广告花费USD", "ROAS", "SEO点击", "转化率%", "可售库存", "库存天数DOS", "商品策略", "广告策略", "运营策略", "SEO策略"];
      const csvRows = [hdr.join(",")];
      filtered.forEach((r) => {
        const pb = pbMap[r.strategy_code] || {};
        const cells = [
          r.brand, r.sku, `"${String(r.title).replace(/"/g, '""')}"`, r.mtd_sales, r.mtd_units,
          r.profit_margin_pct ?? "", r.ad_spend, r.roas ?? "", r.seo_clicks, r.cvr_pct ?? "",
          r.available ?? "", r.dos_days ?? "", pb.label || "", pb.ads_action || "", pb.ops_action || "", pb.seo_action || ""
        ];
        csvRows.push(cells.join(","));
      });
      const blob = new Blob(["\uFEFF" + csvRows.join("\n")], { type: "text/csv;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `Product_Ops_Matrix_${state.brand}_2026-12-28.csv`;
      a.click();
      showToast(`已导出 ${filtered.length} 款商品经营矩阵 CSV`);
    });

    const pal = palette();
    mountChart("chartMonthlyH2", {
      tooltip: { trigger: "axis" },
      legend: { data: ["净销售额 ($)", "广告花费 ($)", "综合 MER"], textStyle: { color: pal.text }, bottom: 0 },
      grid: { left: 56, right: 48, top: 24, bottom: 40 },
      xAxis: { type: "category", data: v.monthly.map((m) => m.month), axisLabel: { color: pal.text } },
      yAxis: [
        { type: "value", axisLabel: { color: pal.text, formatter: (val) => (val >= 1000 ? (val / 1000).toFixed(0) + "k" : val) }, splitLine: { lineStyle: { color: pal.grid } } },
        { type: "value", axisLabel: { color: pal.text, formatter: "{value}x" }, splitLine: { show: false } },
      ],
      series: [
        { name: "净销售额 ($)", type: "bar", data: v.monthly.map((m) => Number(m.net_sales.toFixed(0))), itemStyle: { color: pal.cobalt, borderRadius: [4, 4, 0, 0] } },
        { name: "广告花费 ($)", type: "bar", data: v.monthly.map((m) => Number(m.total_ad_spend.toFixed(0))), itemStyle: { color: pal.amber, borderRadius: [4, 4, 0, 0] } },
        { name: "综合 MER", type: "line", yAxisIndex: 1, smooth: true, data: v.monthly.map((m) => (m.mer !== null ? Number(m.mer.toFixed(2)) : null)), itemStyle: { color: pal.green }, lineStyle: { width: 2.5 } },
      ],
    });
  }

  // ---------- TAB 6: DELLA 用户选型行为看板 ----------
  function renderSelectionTab() {
    const ds = state.raw.della_selection;
    if (!ds) {
      $("tab-selection").innerHTML = `<div class="panel"><div class="empty-state">暂无 DELLA 选型行为数据</div></div>`;
      return;
    }
    const s = ds.summary || {};
    const topicMap = { diy_install: "DIY 安装可行性", sizing: "BTU / 面积选型", line_set: "管线长度与配套", voltage: "115V/230V 电压" };
    const topicStr = Object.entries(ds.presale_topic_totals || {})
      .map(([k, val]) => `${topicMap[k] || k}(${val})`)
      .join(" · ") || "DIY安装 / 选型 / Line Set";

    $("tab-selection").innerHTML = `
      ${
        state.brand === "BELLEZE"
          ? `<div class="disclaimer-note" style="margin-top:0;margin-bottom:14px;">❄️ 当前页面为 <strong>DELLA HVAC 专属用户选型行为看板</strong>（聚焦 BTU 冷量、单/多联 Zone 选型、管线配件、安装视频与站内搜索摩擦）。</div>`
          : ""
      }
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

      <!-- BTU & Zone Sales Structure Charts -->
      <div class="grid-2">
        <div class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">DELLA 用户 BTU 冷量段成交结构（12月 Top 80 SKU）</h2>
              <div class="panel-sub">识别用户真实选购的冷量主力区间与单件客单价（指导首屏 BTU 计算器与选型推荐顺序）</div>
            </div>
          </div>
          <div class="panel-body">
            <div id="chartDellaBtu" class="chart-box-sm" style="margin-bottom:10px;"></div>
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>BTU 冷量段</th><th class="num">净销售额</th><th class="num">销量(件)</th><th class="num">均价</th></tr></thead>
                <tbody>
                  ${(ds.btu_distribution || [])
                    .map(
                      (b) => `<tr>
                        <td><strong>${esc(b.bucket)}</strong></td>
                        <td class="num"><strong>${fmtUSD(b.sales, 0)}</strong></td>
                        <td class="num">${fmtInt(b.units)}</td>
                        <td class="num">${fmtUSD(b.aov, 0)}</td>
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
              <h2 class="panel-title">单联 vs 多联 (Zone 架构) 选型成交结构</h2>
              <div class="panel-sub">多联机贡献高客单与 16.1% 高净利率，单联机仅 1.8% 净利率——选型引导是利润核心杠杆</div>
            </div>
          </div>
          <div class="panel-body">
            <div id="chartDellaZone" class="chart-box-sm" style="margin-bottom:10px;"></div>
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>Zone 架构</th><th class="num">净销售额</th><th class="num">销量(件)</th><th class="num">均价</th></tr></thead>
                <tbody>
                  ${(ds.zone_distribution || [])
                    .map(
                      (z) => `<tr>
                        <td><strong>${esc(z.zone)}</strong></td>
                        <td class="num"><strong>${fmtUSD(z.sales, 0)}</strong></td>
                        <td class="num">${fmtInt(z.units)}</td>
                        <td class="num">${fmtUSD(z.aov, 0)}</td>
                      </tr>`
                    )
                    .join("")}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      <!-- Site Search Intent & No-Result Friction -->
      <div class="grid-2">
        <div class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">DELLA 站内热门选型搜索词 Top 25（意图聚类）</h2>
              <div class="panel-sub">用户高频搜 custom systems / build your own / 6 zone / ceiling cassette / line set / remote</div>
            </div>
          </div>
          <div class="panel-body">
            <div class="table-wrap" style="max-height:360px;overflow-y:auto;">
              <table class="data-table">
                <thead><tr><th>搜索词</th><th>选型意图分类</th><th class="num">12月搜索次数</th></tr></thead>
                <tbody>
                  ${(ds.top_searches || [])
                    .slice(0, 25)
                    .map(
                      (r) => `<tr>
                        <td class="mono"><strong>${esc(r.query)}</strong></td>
                        <td><span class="tag">${esc(r.intent)}</span></td>
                        <td class="num"><strong>${fmtInt(r.searches)}</strong></td>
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
              <h2 class="panel-title">站内无结果搜索词（搜空挽回清单 · 共 139 次流失）</h2>
              <div class="panel-sub">重点挽回：高毛利零配件码（46%净利率）与军警/教师/长者身份折扣（已有落地页但站内搜不到！）</div>
            </div>
          </div>
          <div class="panel-body">
            <div class="table-wrap" style="max-height:360px;overflow-y:auto;">
              <table class="data-table">
                <thead><tr><th>搜空词</th><th>意图</th><th class="num">搜空次数</th><th>优先修复动作</th></tr></thead>
                <tbody>
                  ${(ds.no_result_searches || [])
                    .slice(0, 20)
                    .map(
                      (r) => `<tr>
                        <td class="mono"><strong>${esc(r.query)}</strong></td>
                        <td><span class="tag warn">${esc(r.intent)}</span></td>
                        <td class="num"><span class="tag bad">${fmtInt(r.searches)}</span></td>
                        <td class="panel-sub">${esc(r.action)}</td>
                      </tr>`
                    )
                    .join("")}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      <!-- High-Traffic Sizing Landing Pages & Video Engagement -->
      <div class="grid-2">
        <div class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">高流量选型落地页转化与跳出诊断（12/1–12/28）</h2>
              <div class="panel-sub">重点警惕：55K Five-Zone 吸顶机（3,036 会话仅 1 购买，CVR 0.03%）与泳池热泵集合页（2,841 会话 0 购买）</div>
            </div>
          </div>
          <div class="panel-body">
            <div class="table-wrap" style="max-height:360px;overflow-y:auto;">
              <table class="data-table">
                <thead><tr><th>页面路径</th><th class="num">会话</th><th class="num">跳出率</th><th class="num">加购</th><th class="num">购买</th><th class="num">CVR</th></tr></thead>
                <tbody>
                  ${(ds.landing_pages || [])
                    .slice(0, 18)
                    .map((p) => {
                      const low = p.sessions >= 1000 && p.cvr_pct < 0.2;
                      return `<tr class="${low ? "row-highlight" : ""}">
                        <td class="cell-trunc mono" style="max-width:250px;" title="${esc(p.path)}">${esc(p.path)}</td>
                        <td class="num"><strong>${fmtInt(p.sessions)}</strong></td>
                        <td class="num">${fmtPct(p.bounce_rate_pct, 1)}</td>
                        <td class="num">${fmtInt(p.atc_events)}</td>
                        <td class="num">${fmtInt(p.purchases)}</td>
                        <td class="num"><span class="tag ${low ? "bad" : p.cvr_pct >= 0.8 ? "ok" : ""}">${fmtPct(p.cvr_pct, 2)}</span></td>
                      </tr>`;
                    })
                    .join("")}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">产品与安装视频互动 &amp; 站外选型意图词</h2>
              <div class="panel-sub">${
                state.selSubTab === "gsc"
                  ? "12 月 Google 自然搜索非品牌/选型意图词 Top 25（GSC 终版截至 12-27），指导 SEO 落地页与选型器关键词"
                  : "验证用户是否通过视频消除安装焦虑（安装视频完播率仅 4.4%，建议剪辑 60 秒精简版置顶 PDP）"
              }</div>
            </div>
            <div class="mini-seg" id="selSubTabToggle">
              <button class="mini-seg-btn ${state.selSubTab !== "gsc" ? "active" : ""}" data-sub="video">安装与产品视频 (${(ds.video_engagement || []).length})</button>
              <button class="mini-seg-btn ${state.selSubTab === "gsc" ? "active" : ""}" data-sub="gsc">站外选型词 (${(ds.gsc_sizing_queries || []).length})</button>
            </div>
          </div>
          <div class="panel-body">
            <div class="table-wrap" style="max-height:360px;overflow-y:auto;">
              ${
                state.selSubTab === "gsc"
                  ? `<table class="data-table">
                      <thead><tr><th>Google 搜索选型词</th><th>意图分类</th><th class="num">点击</th><th class="num">曝光</th><th class="num">CTR</th><th class="num">均位</th></tr></thead>
                      <tbody>
                        ${(ds.gsc_sizing_queries || [])
                          .map(
                            (g) => `<tr>
                              <td class="mono"><strong>${esc(g.query)}</strong></td>
                              <td><span class="tag">${esc(g.intent)}</span></td>
                              <td class="num"><strong>${fmtInt(g.clicks)}</strong></td>
                              <td class="num">${fmtInt(g.impressions)}</td>
                              <td class="num">${fmtPct(g.ctr_pct, 2)}</td>
                              <td class="num"><span class="tag ${g.position <= 5 ? "ok" : g.position > 10 ? "warn" : ""}">#${g.position}</span></td>
                            </tr>`
                          )
                          .join("")}
                      </tbody>
                    </table>`
                  : `<table class="data-table">
                      <thead><tr><th>视频标题 / 所在页面</th><th>类型</th><th class="num">播放</th><th class="num">进度</th><th class="num">页面浏览</th></tr></thead>
                      <tbody>
                        ${(ds.video_engagement || [])
                          .slice(0, 15)
                          .map(
                            (v) => `<tr>
                              <td>
                                <div class="cell-trunc" style="max-width:260px;" title="${esc(v.title)}"><strong>${esc(v.title)}</strong></div>
                                <div class="cell-trunc mono panel-sub" style="max-width:260px;">${esc(v.path)}</div>
                              </td>
                              <td><span class="tag ${v.is_install ? "warn" : ""}">${v.is_install ? "安装教程" : "产品卖点"}</span></td>
                              <td class="num"><strong>${fmtInt(v.starts)}</strong></td>
                              <td class="num">${fmtInt(v.progress)}</td>
                              <td class="num">${fmtInt(v.views)}</td>
                            </tr>`
                          )
                          .join("")}
                      </tbody>
                    </table>`
              }
            </div>
          </div>
        </div>
      </div>
    `;

    $("selSubTabToggle")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-sub]");
      if (!btn || btn.dataset.sub === state.selSubTab) return;
      state.selSubTab = btn.dataset.sub;
      renderSelectionTab();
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
      series: [{
        type: "pie",
        radius: ["42%", "70%"],
        center: ["50%", "42%"],
        label: { color: pal.text, formatter: "{b}\n{d}%" },
        data: zones.map((z) => ({ name: z.zone.split(" ")[0], value: Number(z.sales.toFixed(0)) })),
        color: [pal.cobalt, pal.green, pal.violet, pal.amber, pal.teal, pal.red],
      }],
    });
  }

  // ---------- TAB 7: 优化项目与效果追踪看板 (团队价值与品牌优化经验库) ----------
  function getAllProjects() {
    const seeded = state.raw?.optimization_tracker?.seeded_projects || [];
    const overrides = state.customProjects.overrides || {};
    const added = state.customProjects.added || [];
    const deleted = new Set(state.customProjects.deleted || []);
    const mergedSeeded = seeded
      .filter((p) => !deleted.has(p.id))
      .map((p) => (overrides[p.id] ? { ...p, ...overrides[p.id] } : p));
    return [...added, ...mergedSeeded];
  }

  function saveProjectsStore() {
    try { localStorage.setItem(PROJECTS_KEY, JSON.stringify(state.customProjects)); } catch {}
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

    const effCnt = brandProjs.filter((p) => p.status === "有效").length;
    const obsCnt = brandProjs.filter((p) => p.status === "观察中" || p.status === "待验证").length;
    const failCnt = brandProjs.filter((p) => p.status === "无效/回滚").length;

    const statusBadgeCls = (st) => (st === "有效" ? "ok" : st === "无效/回滚" ? "bad" : st === "观察中" ? "warn" : "p1");
    const statusOpts = ["待验证", "观察中", "有效", "无效/回滚"];

    $("tab-tracker").innerHTML = `
      <div class="kpi-grid-4">
        <div class="kpi-card">
          <div class="kpi-label"><span>经验库收录优化项目</span><span class="tag">MCP 审计 + 团队录入</span></div>
          <div class="kpi-value">${brandProjs.length} 项</div>
          <div class="kpi-sub">覆盖广告 / 运营 / SEO 全岗位动作沉淀</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label"><span>已验证有效项目</span><span class="tag ok">可复制打法</span></div>
          <div class="kpi-value" style="color:var(--positive);">${effCnt} 项</div>
          <div class="kpi-sub">经过样本与对照组验证的正向优化</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label"><span>观察中 / 待验证</span><span class="tag warn">防过早下结论</span></div>
          <div class="kpi-value">${obsCnt} 项</div>
          <div class="kpi-sub">等待归因窗口成熟或剔除促销干扰</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label"><span>12 月同期促销与大事件</span><span class="tag">对照组参考基准</span></div>
          <div class="kpi-value">${promos.length} 条</div>
          <div class="kpi-sub">无效/回滚已沉淀 ${failCnt} 项，避免新人重复踩坑</div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">团队优化项目与效果追踪看板（品牌优化经验库）</h2>
            <div class="panel-sub">不仅看结果波动，更追踪团队做了什么、哪些动作真正有效；点击任意行展开「防误判四要素 + 团队复盘五问」</div>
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
              <thead>
                <tr>
                  <th style="width:130px;">负责人</th>
                  <th style="width:82px;">品牌</th>
                  <th>优化项目（点击展开五问复盘）</th>
                  <th>优化前</th>
                  <th>优化后</th>
                  <th>效果</th>
                  <th style="width:110px;">状态</th>
                  <th style="width:76px;text-align:right;">复盘</th>
                </tr>
              </thead>
              <tbody>
                ${
                  filtered.length
                    ? filtered
                        .map((p) => {
                          const isExp = Boolean(state.expandedProjects[p.id]);
                          const impCls = p.impact_dir === "up" ? "ok" : p.impact_dir === "down" ? "bad" : p.impact_dir === "warn" ? "warn" : "neutral";
                          return `
                            <tr data-proj-toggle="${esc(p.id)}" style="cursor:pointer;">
                              <td>
                                <strong>${esc(p.owner)}</strong>
                                <div><span class="tag" style="margin-top:2px;">${esc(p.role)}</span></div>
                              </td>
                              <td><span class="brand-pill ${p.brand === "DELLA" ? "della" : "belleze"}">${esc(p.brand)}</span></td>
                              <td>
                                <strong>${esc(p.project)}</strong>
                                <div class="panel-sub" style="margin-top:2px;">测试周期：${esc(p.test_window)}</div>
                              </td>
                              <td class="mono" style="font-size:12px;">${esc(p.before_metric)}</td>
                              <td class="mono" style="font-size:12px;"><strong>${esc(p.after_metric)}</strong></td>
                              <td><span class="tag ${impCls}">${esc(p.impact)}</span></td>
                              <td onclick="event.stopPropagation();">
                                <select class="status-select ${p.status === "有效" ? "st-done" : p.status === "观察中" ? "st-doing" : "st-todo"}" data-proj-status="${esc(p.id)}">
                                  ${statusOpts.map((opt) => `<option value="${opt}" ${p.status === opt ? "selected" : ""}>${opt}</option>`).join("")}
                                </select>
                              </td>
                              <td style="text-align:right;"><button type="button" class="btn btn-ghost btn-sm">${isExp ? "收起 ▴" : "五问 ▾"}</button></td>
                            </tr>
                            ${
                              isExp
                                ? `<tr class="alert-expand-row">
                                    <td colspan="8">
                                      <div class="five-q-meta">
                                        <div class="meta-chip-box"><div class="kv-label">📅 测试周期</div><div><strong>${esc(p.test_window)}</strong></div></div>
                                        <div class="meta-chip-box"><div class="kv-label">📊 样本量</div><div>${esc(p.sample_size)}</div></div>
                                        <div class="meta-chip-box"><div class="kv-label">⚖️ 对照组设定</div><div>${esc(p.control_group)}</div></div>
                                        <div class="meta-chip-box"><div class="kv-label">🏷️ 同期促销变化（防误判）</div><div>${esc(p.promo_context)}</div></div>
                                      </div>
                                      <div class="five-q-grid">
                                        <div class="q-card"><div class="q-card-title">1. 你发现了什么问题？</div><div>${esc(p.q1_problem)}</div></div>
                                        <div class="q-card"><div class="q-card-title">2. 这个问题影响了多少业务？</div><div>${esc(p.q2_impact)}</div></div>
                                        <div class="q-card"><div class="q-card-title">3. 你采取了什么措施？</div><div>${esc(p.q3_action)}</div></div>
                                        <div class="q-card"><div class="q-card-title">4. 你预期改善多少？</div><div>${esc(p.q4_expected)}</div></div>
                                        <div class="q-card q-result"><div class="q-card-title">5. 最终验证结果如何？</div><div>${esc(p.q5_result)}</div></div>
                                      </div>
                                      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px;flex-wrap:wrap;gap:8px;">
                                        <span class="panel-sub">审计溯源：${esc(p.mcp_source || "团队手动录入")}</span>
                                        <div style="display:flex;gap:8px;">
                                          <button type="button" class="btn btn-sm" data-proj-edit="${esc(p.id)}">编辑五问与结论</button>
                                          ${p.is_custom ? `<button type="button" class="btn btn-sm" data-proj-del="${esc(p.id)}">删除</button>` : ""}
                                        </div>
                                      </div>
                                    </td>
                                  </tr>`
                                : ""
                            }`;
                        })
                        .join("")
                    : `<tr><td colspan="8" class="empty-state">当前筛选条件下暂无优化项目，点击右上角「+ 录入优化项目」开始沉淀团队经验</td></tr>`
                }
              </tbody>
            </table>
          </div>
          <div class="disclaimer-note">
            📚 <strong>经验库治理原则</strong>：所有重要优化必须同时记录<strong>测试周期、样本量、对照组、同期促销变化</strong>与<strong>复盘五问</strong>，避免将节假日/大促自然波动误判为优化成果；长期沉淀后，新成员入职即可一键查阅历史验证结论。
          </div>
        </div>
      </div>

      <!-- Concurrent Promo & Marketing Events Context Ledger -->
      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">12 月同期促销与站内大事件台账（MCP 实测 · 实验防误判参考）</h2>
            <div class="panel-sub">评估任何优化项目前后效果时，先核对是否与下方促销/群发/折扣窗口重叠</div>
          </div>
        </div>
        <div class="panel-body">
          <div class="table-wrap" style="max-height:260px;overflow-y:auto;">
            <table class="data-table">
              <thead><tr><th>日期</th><th>事件类型</th><th>渠道</th><th>活动/规则名称</th><th>状态</th></tr></thead>
              <tbody>
                ${promos
                  .map(
                    (ev) => `<tr>
                      <td class="mono"><strong>${esc(ev.date)}</strong></td>
                      <td><span class="tag">${esc(ev.category)}</span></td>
                      <td>${esc(ev.channel)}</td>
                      <td>${esc(ev.title)}</td>
                      <td><span class="tag ok">${esc(ev.status)}</span></td>
                    </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    $("btnAddProject")?.addEventListener("click", () => openProjectDrawer(null));
    $("trackerRolePills")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-role]");
      if (btn) { state.trackerRoleFilter = btn.dataset.role; renderTrackerTab(); }
    });
    $("trackerStatusPills")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-st]");
      if (btn) { state.trackerStatusFilter = btn.dataset.st; renderTrackerTab(); }
    });
    document.querySelectorAll("[data-proj-toggle]").forEach((tr) => {
      tr.addEventListener("click", () => {
        const id = tr.dataset.projToggle;
        state.expandedProjects[id] = !state.expandedProjects[id];
        renderTrackerTab();
      });
    });
    document.querySelectorAll("[data-proj-status]").forEach((sel) => {
      sel.addEventListener("change", () => {
        const id = sel.dataset.projStatus;
        const added = state.customProjects.added || [];
        const idx = added.findIndex((x) => x.id === id);
        if (idx >= 0) added[idx].status = sel.value;
        else {
          state.customProjects.overrides = state.customProjects.overrides || {};
          state.customProjects.overrides[id] = { ...(state.customProjects.overrides[id] || {}), status: sel.value };
        }
        saveProjectsStore();
        renderHeaderMeta();
        renderTrackerTab();
        showToast(`优化项目状态已更新为「${sel.value}」`);
      });
    });
    document.querySelectorAll("[data-proj-edit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const found = getAllProjects().find((x) => x.id === btn.dataset.projEdit);
        if (found) openProjectDrawer(found);
      });
    });
    document.querySelectorAll("[data-proj-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.projDel;
        state.customProjects.added = (state.customProjects.added || []).filter((x) => x.id !== id);
        saveProjectsStore();
        renderHeaderMeta();
        renderTrackerTab();
        showToast("已删除自定义优化项目");
      });
    });
    $("btnExportPlaybook")?.addEventListener("click", () => {
      const payload = { exported_at: new Date().toISOString(), projects: getAllProjects() };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `Brand_Optimization_Playbook_${state.raw.meta.latest_closed_day}.json`;
      a.click();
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
          if (!Array.isArray(list)) throw new Error("格式无效");
          const seededIds = new Set((state.raw?.optimization_tracker?.seeded_projects || []).map((x) => x.id));
          state.customProjects.added = list.filter((x) => !seededIds.has(x.id)).map((x) => ({ ...x, is_custom: true }));
          state.customProjects.overrides = {};
          list.filter((x) => seededIds.has(x.id)).forEach((x) => { state.customProjects.overrides[x.id] = x; });
          saveProjectsStore();
          renderHeaderMeta();
          renderTrackerTab();
          showToast(`成功导入 ${list.length} 条经验库项目`);
        } catch {
          showToast("导入失败：请上传标准经验库 JSON 文件");
        }
      };
      reader.readAsText(file);
    });
  }

  function openProjectDrawer(proj) {
    $("projectDrawer").classList.remove("hidden");
    $("projectDrawerTitle").textContent = proj ? "编辑优化项目与复盘五问" : "录入新优化项目（复盘五问）";
    $("pfId").value = proj ? proj.id : "";
    $("pfBrand").value = proj ? proj.brand : (state.brand === "BELLEZE" ? "BELLEZE" : "DELLA");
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

  // ---------- Drawers: Target Editor & Source Health ----------
  const TARGET_FIELDS = [
    ["net_sales", "月度净销售额目标 ($)"],
    ["orders", "月度订单量目标 (单)"],
    ["ad_spend", "月度广告预算 ($)"],
    ["contrib_profit", "广告后贡献利润目标 ($)"],
    ["contrib_margin_pct", "贡献利润率目标 (%)"],
    ["mer", "综合 MER 目标 (x)"],
    ["cvr_pct", "网站转化率目标 (%)"],
    ["aov", "客单价目标 ($)"],
    ["organic_share_pct", "自然搜索占比目标 (%)"],
  ];

  function openTargetsDrawer() {
    $("targetsDrawer").classList.remove("hidden");
    const dt = getBrandTargets("DELLA");
    const bt = getBrandTargets("BELLEZE");
    $("dellaTargetsGrid").innerHTML = TARGET_FIELDS.map(
      ([k, lbl]) => `<div>
        <label class="field-label">${esc(lbl)}</label>
        <input class="input" type="number" step="any" data-brand="DELLA" data-key="${k}" value="${dt[k]}" />
      </div>`
    ).join("");
    $("bellezeTargetsGrid").innerHTML = TARGET_FIELDS.map(
      ([k, lbl]) => `<div>
        <label class="field-label">${esc(lbl)}</label>
        <input class="input" type="number" step="any" data-brand="BELLEZE" data-key="${k}" value="${bt[k]}" />
      </div>`
    ).join("");
  }

  function openSettingsDrawer() {
    $("settingsDrawer").classList.remove("hidden");
    const D = state.raw.brands.DELLA.profit;
    const B = state.raw.brands.BELLEZE.profit;
    $("methodologyBox").innerHTML = `
      <div><strong>1. 广告后贡献利润</strong> = 独立站净销售额 × 品牌广告前贡献率 − 全渠道官方广告花费</div>
      <div style="margin-top:6px;">• <strong>DELLA 广告前贡献率 ${D.pre_ad_margin_pct}%</strong>（保本 MER <strong>${D.breakeven_mer}x</strong>）：来源 2026-12 MSKU成本表（Shopify 净销 $${D.workbook_dec_sales.toLocaleString()}，广告后净利 $${D.workbook_dec_profit.toLocaleString()}，已扣广告费与 12/1–12/28 全渠道真实广告花费完全一致；对照 10–11 月普通利润表 27.61%）。</div>
      <div style="margin-top:4px;">• <strong>BELLEZE 广告前贡献率 ${B.pre_ad_margin_pct}%</strong>（保本 MER <strong>${B.breakeven_mer}x</strong>）：来源 2026-10~11 普通利润表 Shopify 实测 30.14%，与 12 月 MSKU成本表反算（30.14%）精确吻合。</div>
      <div style="margin-top:6px;"><strong>2. 全渠道广告花费</strong>：DELLA = Google + Meta(国内+美国双户) + Bing；BELLEZE = Google + Meta(双户) + Bing + Pinterest。</div>
      <div style="margin-top:4px;"><strong>3. 月底预测模型</strong>：按 12/1–12/28 已闭日均速率线性外推至 31 天；剩余日需销售额 = max(0, 目标 − 累计) ÷ 剩余 3 天。</div>
    `;
    $("sourceHealthGrid").innerHTML = (state.raw.source_health || [])
      .map(
        (s) => `<div class="watermark-item">
          <div style="font-weight:700;">${esc(s.label)}</div>
          <div style="margin-top:4px;display:flex;justify-content:space-between;align-items:center;">
            <span class="tag ${s.status === "ok" ? "ok" : "warn"}">${s.status === "ok" ? "正常" : "关注"}</span>
            <span class="mono">${esc(s.watermark)}</span>
          </div>
          <div class="panel-sub" style="margin-top:3px;">${esc(s.note)}</div>
        </div>`
      )
      .join("");
  }

  // ---------- Export Markdown Briefing ----------
  function exportMarkdown() {
    const m = state.raw.meta;
    const v = getActiveView();
    const d28 = v.kpis.d28;
    const mtd = v.kpis.mtd;
    const t = v.targets;
    const projSales = (mtd.net_sales / m.days_elapsed) * m.days_in_month;
    const projProfit = (mtd.contrib_profit / m.days_elapsed) * m.days_in_month;
    const remSales = Math.max(0, t.net_sales - mtd.net_sales);
    const lines = [
      `# ${v.label} 高管经营简报（美西闭日：${m.latest_closed_day}）`,
      ``,
      `## 1. 经营核心指标与月底预测`,
      `- 时间进度：${m.days_elapsed}/${m.days_in_month} 天 (${m.time_progress_pct}%)，剩余 ${m.days_remaining} 天`,
      `- 净销售额：昨日 ${fmtUSD(d28.net_sales, 0)} | 本月累计 ${fmtUSD(mtd.net_sales, 0)} / 目标 ${fmtUSD(t.net_sales, 0)} (${(mtd.net_sales / t.net_sales * 100).toFixed(1)}%) | 预计月底 ${fmtUSD(projSales, 0)}`,
      `- 广告花费：昨日 ${fmtUSD(d28.ad_spend, 0)} | 本月累计 ${fmtUSD(mtd.ad_spend, 0)} / 预算 ${fmtUSD(t.ad_spend, 0)} | 剩余可用预算 ${fmtUSD(t.ad_spend - mtd.ad_spend, 0)}`,
      `- **广告后贡献利润**：昨日 ${fmtUSD(d28.contrib_profit, 0)} (${fmtPct(d28.contrib_margin_pct, 2)}) | 本月累计 ${fmtUSD(mtd.contrib_profit, 0)} (${fmtPct(mtd.contrib_margin_pct, 2)}) / 目标 ${fmtUSD(t.contrib_profit, 0)} (${(mtd.contrib_profit / t.contrib_profit * 100).toFixed(1)}%) | 预计月底 ${fmtUSD(projProfit, 0)}`,
      `- **综合 MER**：昨日 ${fmtX(d28.mer)} | 本月累计 ${fmtX(mtd.mer)}（目标 ${fmtX(t.mer)}，保本线 ${fmtX(v.profit.breakeven_mer)}）`,
      `- 剩余每天需完成销售额：${remSales > 0 ? fmtUSD(remSales / m.days_remaining, 0) : "已达标"}`,
      `- 网站转化率：${fmtPct(mtd.cvr_pct, 2)} | 客单价：${fmtUSD(mtd.aov, 0)} | 自然搜索销售额占比：${fmtPct(mtd.organic_share_pct, 1)}`,
      ``,
      `## 2. 团队异常预警清单（共 ${v.alerts.length} 项）`,
      ...v.alerts.map((a) => `- [${a.priority}] [${a.brand}] (${a.owner} · ${state.alertStatuses[a.id] || a.default_status}) ${a.title} — ${a.summary}`),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `DTC_Executive_Brief_${v.brandKey}_${m.latest_closed_day}.md`;
    a.click();
    showToast("高管 Markdown 简报已导出");
  }

  // ---------- Navigation & Switching ----------
  function switchBrand(br) {
    if (!["ALL", "DELLA", "BELLEZE"].includes(br) || br === state.brand) return;
    state.brand = br;
    document.querySelectorAll(".brand-btn").forEach((b) => b.classList.toggle("active", b.dataset.brand === br));
    renderHeaderMeta();
    renderCurrentTab();
  }

  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll(".nav-tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    document.querySelectorAll(".tab-view").forEach((v) => v.classList.toggle("hidden", v.id !== `tab-${tab}`));
    renderCurrentTab();
  }

  function renderCurrentTab() {
    if (!state.raw) return;
    if (state.activeTab === "overview") renderOverview();
    else if (state.activeTab === "products") renderProductsTab();
    else if (state.activeTab === "ads") renderAdsTab();
    else if (state.activeTab === "funnel") renderFunnelTab();
    else if (state.activeTab === "seo") renderSeoTab();
    else if (state.activeTab === "selection") renderSelectionTab();
    else if (state.activeTab === "tracker") renderTrackerTab();
  }

  function showAuthGate() {
    $("appShell").classList.add("hidden");
    $("authOverlay").classList.remove("hidden");
    setTimeout(() => $("loginPassword")?.focus(), 40);
  }
  function showAppShell() {
    $("authOverlay").classList.add("hidden");
    $("appShell").classList.remove("hidden");
  }

  // ---------- Event Binding & Boot ----------
  function bindEvents() {
    $("loginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errEl = $("loginError");
      errEl.classList.add("hidden");
      const btn = $("loginSubmitBtn");
      btn.disabled = true;
      try {
        const pw = $("loginPassword").value;
        const remember = $("loginRemember").checked;
        const data = await fetchAndDecrypt(pw);
        state.raw = data;
        state.passphrase = pw;
        try {
          if (remember) localStorage.setItem(SESSION_KEY, JSON.stringify({ pw, exp: Date.now() + 30 * 86400 * 1000 }));
          else localStorage.removeItem(SESSION_KEY);
        } catch {}
        $("loginPassword").value = "";
        showAppShell();
        renderHeaderMeta();
        renderCurrentTab();
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove("hidden");
      } finally {
        btn.disabled = false;
      }
    });

    $("btnLogout").addEventListener("click", () => {
      state.raw = null;
      state.passphrase = null;
      try { localStorage.removeItem(SESSION_KEY); } catch {}
      showAuthGate();
    });

    $("brandSwitcher").addEventListener("click", (e) => {
      const btn = e.target.closest(".brand-btn");
      if (btn) switchBrand(btn.dataset.brand);
    });

    $("navTabs").addEventListener("click", (e) => {
      const btn = e.target.closest(".nav-tab");
      if (btn) switchTab(btn.dataset.tab);
    });

    $("btnThemeToggle").addEventListener("click", () => setTheme(getTheme() === "dark" ? "light" : "dark"));
    $("btnExportMd").addEventListener("click", exportMarkdown);
    $("btnOpenTargets").addEventListener("click", openTargetsDrawer);
    $("btnCloseTargets").addEventListener("click", () => $("targetsDrawer").classList.add("hidden"));
    $("targetsDrawer").addEventListener("click", (e) => { if (e.target === $("targetsDrawer")) $("targetsDrawer").classList.add("hidden"); });

    $("btnOpenSettings").addEventListener("click", openSettingsDrawer);
    $("btnCloseSettings").addEventListener("click", () => $("settingsDrawer").classList.add("hidden"));
    $("settingsDrawer").addEventListener("click", (e) => { if (e.target === $("settingsDrawer")) $("settingsDrawer").classList.add("hidden"); });

    $("btnCloseProject")?.addEventListener("click", () => $("projectDrawer").classList.add("hidden"));
    $("btnCancelProject")?.addEventListener("click", () => $("projectDrawer").classList.add("hidden"));
    $("projectDrawer")?.addEventListener("click", (e) => { if (e.target === $("projectDrawer")) $("projectDrawer").classList.add("hidden"); });

    $("projectForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const existingId = $("pfId").value.trim();
      const imp = $("pfImpact").value.trim();
      const st = $("pfStatus").value;
      const obj = {
        id: existingId || `opt-custom-${Date.now()}`,
        brand: $("pfBrand").value,
        role: $("pfRole").value,
        owner: $("pfOwner").value.trim(),
        project: $("pfProject").value.trim(),
        before_metric: $("pfBefore").value.trim(),
        after_metric: $("pfAfter").value.trim(),
        impact: imp,
        impact_dir: st === "有效" || imp.startsWith("+") ? "up" : st === "无效/回滚" ? "down" : "warn",
        status: st,
        test_window: $("pfWindow").value.trim(),
        sample_size: $("pfSample").value.trim(),
        control_group: $("pfControl").value.trim(),
        promo_context: $("pfPromo").value.trim(),
        q1_problem: $("pfQ1").value.trim(),
        q2_impact: $("pfQ2").value.trim(),
        q3_action: $("pfQ3").value.trim(),
        q4_expected: $("pfQ4").value.trim(),
        q5_result: $("pfQ5").value.trim(),
      };
      const seededIds = new Set((state.raw?.optimization_tracker?.seeded_projects || []).map((x) => x.id));
      if (existingId && seededIds.has(existingId)) {
        state.customProjects.overrides = state.customProjects.overrides || {};
        state.customProjects.overrides[existingId] = obj;
      } else {
        state.customProjects.added = state.customProjects.added || [];
        const idx = state.customProjects.added.findIndex((x) => x.id === obj.id);
        obj.is_custom = true;
        obj.mcp_source = "团队在线录入（本地持久化，支持导出共享）";
        if (idx >= 0) state.customProjects.added[idx] = obj;
        else state.customProjects.added.unshift(obj);
      }
      saveProjectsStore();
      state.expandedProjects[obj.id] = true;
      $("projectDrawer").classList.add("hidden");
      renderHeaderMeta();
      renderTrackerTab();
      showToast("优化项目与复盘五问已保存至经验库");
    });

    $("targetsForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const next = { DELLA: {}, BELLEZE: {} };
      document.querySelectorAll("#targetsForm input[data-brand]").forEach((inp) => {
        const val = Number(inp.value);
        if (!Number.isNaN(val) && val >= 0) next[inp.dataset.brand][inp.dataset.key] = val;
      });
      state.customTargets = next;
      try { localStorage.setItem(TARGETS_KEY, JSON.stringify(next)); } catch {}
      $("targetsDrawer").classList.add("hidden");
      renderCurrentTab();
      showToast("月度目标已保存，达成率与月底预测已实时重算");
    });

    $("btnResetTargets").addEventListener("click", () => {
      state.customTargets = {};
      try { localStorage.removeItem(TARGETS_KEY); } catch {}
      openTargetsDrawer();
      renderCurrentTab();
      showToast("已恢复默认基准目标");
    });
  }

  async function init() {
    try {
      const savedTheme = localStorage.getItem(THEME_KEY);
      if (savedTheme === "dark" || savedTheme === "light") setTheme(savedTheme);
    } catch {}
    loadLocalPrefs();
    bindEvents();

    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.pw && (!parsed.exp || parsed.exp > Date.now())) {
          const data = await fetchAndDecrypt(parsed.pw);
          state.raw = data;
          state.passphrase = parsed.pw;
          showAppShell();
          renderHeaderMeta();
          renderCurrentTab();
          return;
        }
      }
    } catch {
      try { localStorage.removeItem(SESSION_KEY); } catch {}
    }
    showAuthGate();
  }

  init();
})();
