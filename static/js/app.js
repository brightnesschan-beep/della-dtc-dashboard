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
  const THEME_KEY = "della_belleze_theme_v2";

  const state = {
    brand: "ALL", // "ALL" | "DELLA" | "BELLEZE"
    activeTab: "overview",
    attrWindow: "7d", // "7d" | "daily"
    alertPrioFilter: "ALL", // "ALL" | "P0" | "P1" | "P2"
    alertOwnerFilter: "ALL", // "ALL" | "运营" | "广告" | "SEO"
    campOnlyBad: false,
    expandedAlerts: {},
    raw: null,
    passphrase: null,
    customTargets: {},
    alertStatuses: {},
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

  // ---------- TAB 5: 商品 · 库存 · 利润 ----------
  function renderProductsTab() {
    const v = getActiveView();
    const D = state.raw.brands.DELLA;
    const B = state.raw.brands.BELLEZE;

    const heroRows = v.isCombined
      ? [...D.inventory.hero_skus.slice(0, 15).map((r) => ({ ...r, brand: "DELLA" })), ...B.inventory.hero_skus.slice(0, 15).map((r) => ({ ...r, brand: "BELLEZE" }))]
          .sort((a, b) => b.mtd_sales - a.mtd_sales)
      : v.inventory.hero_skus;

    const catRows = v.isCombined
      ? [...D.profit.categories.map((r) => ({ ...r, brand: "DELLA" })), ...B.profit.categories.map((r) => ({ ...r, brand: "BELLEZE" }))]
          .sort((a, b) => b.net_sales - a.net_sales)
      : v.profit.categories;

    $("tab-products").innerHTML = `
      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">热销主推 SKU 销售走势与 Sage 实时可售库存（Qty_Available）</h2>
            <div class="panel-sub">同步展示 12 月净销、近 7 日 vs 前 7 日周环比、实时可售库存与在途 PO 库存</div>
          </div>
        </div>
        <div class="panel-body">
          <div class="table-wrap" style="max-height:420px;overflow-y:auto;">
            <table class="data-table">
              <thead>
                <tr>
                  ${v.isCombined ? "<th>品牌</th>" : ""}
                  <th>SKU</th>
                  <th>商品名称</th>
                  <th class="num">12月净销</th>
                  <th class="num">近7日净销</th>
                  <th class="num">7日环比</th>
                  <th class="num">可售库存</th>
                  <th class="num">在途</th>
                  <th>分仓明细</th>
                </tr>
              </thead>
              <tbody>
                ${heroRows
                  .map(
                    (r) => `<tr>
                      ${v.isCombined ? `<td><span class="brand-pill ${r.brand === "DELLA" ? "della" : "belleze"}">${r.brand}</span></td>` : ""}
                      <td class="mono"><strong>${esc(r.sku)}</strong></td>
                      <td class="cell-trunc" title="${esc(r.title)}">${esc(r.title)}</td>
                      <td class="num"><strong>${fmtUSD(r.mtd_sales, 0)}</strong> (${r.mtd_units}件)</td>
                      <td class="num">${fmtUSD(r.sales_7d, 0)}</td>
                      <td class="num">${deltaBadge(r.wow_sales_pct)}</td>
                      <td class="num"><span class="tag ${r.available === 0 ? "bad" : r.available !== null && r.available <= 15 ? "warn" : "ok"}">${r.available !== null ? fmtInt(r.available) : "—"}</span></td>
                      <td class="num">${r.in_transit ? fmtInt(r.in_transit) : "—"}</td>
                      <td class="panel-sub">${esc(r.warehouses)}</td>
                    </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>
      </div>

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

    const pal = palette();
    mountChart("chartMonthlyH2", {
      tooltip: { trigger: "axis" },
      legend: { data: ["净销售额 ($)", "广告花费 ($)", "综合 MER"], textStyle: { color: pal.text }, bottom: 0 },
      grid: { left: 56, right: 48, top: 18, bottom: 40 },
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
    else if (state.activeTab === "ads") renderAdsTab();
    else if (state.activeTab === "funnel") renderFunnelTab();
    else if (state.activeTab === "seo") renderSeoTab();
    else if (state.activeTab === "products") renderProductsTab();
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
