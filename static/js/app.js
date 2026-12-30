/* ==========================================================================
   DELLA DTC Executive Dashboard — Frontend Controller & ECharts Visualizer
   100% Self-Hosted, Strictly Window-Aligned (7d/30d/MTD/90d/Monthly)
   ========================================================================== */
(function () {
  "use strict";

  const IS_OFFLINE = Boolean(window.__OFFLINE_SNAPSHOT__);
  const STATIC_CFG = window.__STATIC_PAGES_CONFIG__ || null;
  const IS_STATIC_PAGES = Boolean(STATIC_CFG);
  const state = {
    role: IS_OFFLINE ? "viewer" : null,
    authEnabled: !IS_OFFLINE,
    window: (STATIC_CFG && STATIC_CFG.defaultWindow) || "30d",
    activeTab: "overview",
    diagFilter: "all",
    prodPlatform: "google",
    prodCategory: null,
    opsOperatorFilter: "all",
    opsTypeFilter: "all",
    opsMetaFilter: "all",
    metaSubTab: "creatives",
    metaCreativeFilter: "all",
    metaCampFilter: "all",
    data: null,
    charts: {},
    syncPollTimer: null,
    geoSearch: "",
    staticPassphrase: null,
    staticCache: {},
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
    return "$" + Number(v).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  };
  const fmtInt = (v) => {
    if (v === null || v === undefined || Number.isNaN(Number(v))) return "—";
    return Math.round(Number(v)).toLocaleString("en-US");
  };
  const fmtPct = (v, digits = 1) => {
    if (v === null || v === undefined || Number.isNaN(Number(v))) return "—";
    return Number(v).toFixed(digits) + "%";
  };
  const fmtRoas = (v) => {
    if (v === null || v === undefined || Number.isNaN(Number(v))) return "—";
    return Number(v).toFixed(2) + "x";
  };
  const fmtLocalTime = (iso) => {
    if (!iso) return "—";
    try {
      const d = new Date(iso);
      return d.toLocaleString(undefined, {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      });
    } catch {
      return iso;
    }
  };

  function deltaBadge(dp, invertGood = false, prefix = "") {
    if (dp === null || dp === undefined) return `<span class="delta flat">${prefix ? prefix + " " : ""}—</span>`;
    const num = Number(dp);
    const arrow = num > 0 ? "↑" : num < 0 ? "↓" : "→";
    let cls = "flat";
    if (Math.abs(num) >= 0.3) {
      const isGood = invertGood ? num < 0 : num > 0;
      cls = isGood ? "up" : "down";
    }
    return `<span class="delta ${cls}">${prefix ? prefix + " " : ""}${arrow} ${num > 0 ? "+" : ""}${num.toFixed(1)}%</span>`;
  }

  function ppBadge(pp, prefix = "") {
    if (pp === null || pp === undefined) return `<span class="delta flat">${prefix ? prefix + " " : ""}—</span>`;
    const num = Number(pp);
    const arrow = num > 0 ? "↑" : num < 0 ? "↓" : "→";
    let cls = "flat";
    if (Math.abs(num) >= 0.05) {
      cls = num > 0 ? "up" : "down";
    }
    return `<span class="delta ${cls}">${prefix ? prefix + " " : ""}${arrow} ${num > 0 ? "+" : ""}${num.toFixed(2)}pp</span>`;
  }

  function showToast(msg, duration = 3200) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.add("hidden"), duration);
  }

  async function apiFetch(url, opts = {}) {
    const res = await fetch(url, {
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
      ...opts,
    });
    if (res.status === 401) {
      showAuthGate();
      throw new Error("Unauthorized");
    }
    const text = await res.text();
    let body = {};
    try {
      body = text ? JSON.parse(text) : {};
    } catch {
      body = { detail: text };
    }
    if (!res.ok) {
      throw new Error(body.detail || `HTTP ${res.status}`);
    }
    return body;
  }

  // ---------- Theme ----------
  function getTheme() {
    return document.documentElement.getAttribute("data-theme") || "light";
  }
  function setTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    try {
      localStorage.setItem("della_theme", theme);
    } catch {}
    $("btnThemeToggle").textContent = theme === "dark" ? "浅色" : "深色";
    if (state.data) renderCurrentTab();
  }
  function chartPalette() {
    const dark = getTheme() === "dark";
    return {
      text: dark ? "#cbd5e1" : "#475569",
      muted: dark ? "#64748b" : "#94a3b8",
      grid: dark ? "#1f2937" : "#e2e8f0",
      bg: dark ? "#111827" : "#ffffff",
      cobalt: dark ? "#3b82f6" : "#1d4ed8",
      teal: "#0d9488",
      amber: "#d97706",
      green: "#059669",
      crimson: "#dc2626",
      slate: "#64748b",
      indigo: "#4f46e5",
    };
  }

  function mountChart(domId, option) {
    const el = $(domId);
    if (!el || typeof window.echarts === "undefined") return;
    if (state.charts[domId]) {
      try {
        state.charts[domId].dispose();
      } catch {}
    }
    const inst = window.echarts.init(el);
    inst.setOption(option, true);
    state.charts[domId] = inst;
  }

  window.addEventListener("resize", () => {
    Object.values(state.charts).forEach((c) => {
      try {
        c.resize();
      } catch {}
    });
  });

  // ---------- Static Pages (GitHub Pages AES-256-GCM) ----------
  const STATIC_SESSION_KEY = "della_ghpages_auth_v1";

  function _b64ToBytes(b64) {
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }

  async function decryptStaticBundle(bundle, passphrase) {
    if (!bundle || !bundle.ct) throw new Error("数据包格式无效");
    if (!window.crypto || !window.crypto.subtle) {
      throw new Error("当前浏览器不支持安全加密上下文（请通过 HTTPS 链接访问）");
    }
    const enc = new TextEncoder();
    const keyMat = await window.crypto.subtle.importKey(
      "raw",
      enc.encode(passphrase),
      { name: "PBKDF2" },
      false,
      ["deriveKey"]
    );
    const aesKey = await window.crypto.subtle.deriveKey(
      {
        name: "PBKDF2",
        salt: _b64ToBytes(bundle.salt),
        iterations: Number(bundle.iter || 100000),
        hash: "SHA-256",
      },
      keyMat,
      { name: "AES-GCM", length: 256 },
      false,
      ["decrypt"]
    );
    try {
      const plainBuf = await window.crypto.subtle.decrypt(
        { name: "AES-GCM", iv: _b64ToBytes(bundle.iv) },
        aesKey,
        _b64ToBytes(bundle.ct)
      );
      return JSON.parse(new TextDecoder().decode(plainBuf));
    } catch {
      throw new Error("访问口令不正确，请重试");
    }
  }

  async function fetchStaticWindow(win, passphrase) {
    const fileWin = win === "monthly" ? "90d" : win;
    const cacheKey = `${fileWin}:${passphrase.length}`;
    if (state.staticCache[cacheKey]) return state.staticCache[cacheKey];
    const base = (STATIC_CFG.dataBase || "./data").replace(/\/+$/, "");
    const ver = STATIC_CFG.buildId ? `?v=${encodeURIComponent(STATIC_CFG.buildId)}` : "";
    const url = `${base}/dashboard_${encodeURIComponent(fileWin)}.enc.json${ver}`;
    const res = await fetch(url, { cache: "no-cache" });
    if (!res.ok) throw new Error(`数据加载失败 (HTTP ${res.status})`);
    const bundle = await res.json();
    const data = await decryptStaticBundle(bundle, passphrase);
    state.staticCache[cacheKey] = data;
    return data;
  }

  // ---------- Auth & Init ----------
  function showAuthGate() {
    $("appShell").classList.add("hidden");
    $("authOverlay").classList.remove("hidden");
    setTimeout(() => $("loginPassword")?.focus(), 50);
  }

  function showAppShell() {
    $("authOverlay").classList.add("hidden");
    $("appShell").classList.remove("hidden");

    const isAdmin = state.role === "admin" && !IS_OFFLINE && !IS_STATIC_PAGES;
    $("roleBadge").textContent = IS_OFFLINE
      ? "离线只读"
      : IS_STATIC_PAGES
      ? "在线加密只读"
      : isAdmin
      ? "管理员"
      : "高管只读";
    $("roleBadge").className = "role-tag" + (isAdmin ? " admin" : "");

    $("btnRefresh").classList.toggle("hidden", !isAdmin);
    $("btnLogout").classList.toggle("hidden", IS_OFFLINE || (!IS_STATIC_PAGES && !state.authEnabled));
    $("offlineBadge").classList.toggle("hidden", !IS_OFFLINE);
    $("exportDropdown").classList.toggle("hidden", IS_OFFLINE || IS_STATIC_PAGES);
    $("windowSwitcher").classList.toggle("hidden", IS_OFFLINE && !window.__OFFLINE_SNAPSHOTS__);
  }

  async function init() {
    try {
      const saved = localStorage.getItem("della_theme");
      if (saved === "dark" || saved === "light") setTheme(saved);
    } catch {}

    bindEvents();

    if (IS_OFFLINE) {
      const snaps = window.__OFFLINE_SNAPSHOTS__;
      state.data = (snaps && snaps[state.window]) || window.__OFFLINE_SNAPSHOT__;
      showAppShell();
      renderAllMeta();
      renderCurrentTab();
      return;
    }

    if (IS_STATIC_PAGES) {
      try {
        const raw = localStorage.getItem(STATIC_SESSION_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.pw && (!parsed.exp || parsed.exp > Date.now())) {
            const data = await fetchStaticWindow(state.window, parsed.pw);
            state.staticPassphrase = parsed.pw;
            state.role = "viewer";
            state.data = data;
            showAppShell();
            renderAllMeta();
            renderCurrentTab();
            return;
          }
        }
      } catch {
        try {
          localStorage.removeItem(STATIC_SESSION_KEY);
        } catch {}
      }
      showAuthGate();
      return;
    }

    try {
      const st = await apiFetch("/api/auth/status");
      state.authEnabled = Boolean(st.auth_enabled);
      state.role = st.role;
      if (st.authenticated) {
        showAppShell();
        await loadDashboard();
        checkSyncPolling();
      } else {
        showAuthGate();
      }
    } catch {
      showAuthGate();
    }
  }

  async function loadDashboard() {
    try {
      if (IS_OFFLINE && window.__OFFLINE_SNAPSHOTS__) {
        const key = state.window === "monthly" ? "90d" : state.window;
        state.data = window.__OFFLINE_SNAPSHOTS__[key] || window.__OFFLINE_SNAPSHOT__;
        state.prodCategory = null;
        renderAllMeta();
        renderCurrentTab();
        return;
      }
      if (IS_STATIC_PAGES) {
        if (!state.staticPassphrase) {
          showAuthGate();
          return;
        }
        const data = await fetchStaticWindow(state.window, state.staticPassphrase);
        state.data = data;
        state.prodCategory = null;
        renderAllMeta();
        renderCurrentTab();
        return;
      }
      const data = await apiFetch(`/api/dashboard?window=${encodeURIComponent(state.window)}`);
      state.data = data;
      state.prodCategory = null;
      renderAllMeta();
      renderCurrentTab();
    } catch (err) {
      if (err.message !== "Unauthorized") {
        showToast("加载数据失败：" + err.message);
      }
    }
  }

  // ---------- Event Binding ----------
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
        if (IS_STATIC_PAGES) {
          const data = await fetchStaticWindow(state.window, pw);
          state.staticPassphrase = pw;
          state.role = "viewer";
          state.data = data;
          try {
            if (remember) {
              localStorage.setItem(
                STATIC_SESSION_KEY,
                JSON.stringify({ pw, exp: Date.now() + 30 * 86400 * 1000 })
              );
            } else {
              localStorage.removeItem(STATIC_SESSION_KEY);
            }
          } catch {}
          $("loginPassword").value = "";
          showAppShell();
          renderAllMeta();
          renderCurrentTab();
          return;
        }
        const res = await fetch("/api/auth/login", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            password: pw,
            remember: remember,
          }),
        });
        const body = await res.json();
        if (!res.ok) throw new Error(body.detail || "登录失败");
        state.role = body.role;
        $("loginPassword").value = "";
        showAppShell();
        await loadDashboard();
        checkSyncPolling();
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove("hidden");
      } finally {
        btn.disabled = false;
      }
    });

    $("btnLogout").addEventListener("click", async () => {
      if (IS_STATIC_PAGES) {
        state.staticPassphrase = null;
        state.staticCache = {};
        state.role = null;
        try {
          localStorage.removeItem(STATIC_SESSION_KEY);
        } catch {}
        showAuthGate();
        return;
      }
      await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
      state.role = null;
      showAuthGate();
    });

    $("btnThemeToggle").addEventListener("click", () => {
      setTheme(getTheme() === "dark" ? "light" : "dark");
    });

    $("windowSwitcher").addEventListener("click", async (e) => {
      const btn = e.target.closest(".window-btn");
      if (!btn || (IS_OFFLINE && !window.__OFFLINE_SNAPSHOTS__)) return;
      const w = btn.dataset.window;
      if (!w || w === state.window) return;
      state.window = w;
      document.querySelectorAll(".window-btn").forEach((b) => b.classList.toggle("active", b.dataset.window === w));
      await loadDashboard();
    });

    $("navTabs").addEventListener("click", (e) => {
      const tabBtn = e.target.closest(".nav-tab");
      if (!tabBtn) return;
      switchTab(tabBtn.dataset.tab);
    });

    $("btnRefresh").addEventListener("click", async () => {
      try {
        $("btnRefresh").disabled = true;
        const res = await apiFetch("/api/sync/full", { method: "POST" });
        showToast(res.message || "已开始后台全量同步");
        checkSyncPolling(true);
      } catch (err) {
        showToast("触发同步失败：" + err.message);
        $("btnRefresh").disabled = false;
      }
    });

    $("btnExportMenu").addEventListener("click", (e) => {
      e.stopPropagation();
      $("exportMenu").classList.toggle("hidden");
    });
    document.addEventListener("click", () => $("exportMenu").classList.add("hidden"));

    $("btnExportOfflineHtml").addEventListener("click", () => {
      window.location.href = `/api/export/offline-html?window=${encodeURIComponent(state.window)}`;
      showToast("正在生成离线单文件 HTML 快照...");
    });
    $("btnExportMarkdown").addEventListener("click", () => {
      window.location.href = `/api/export/markdown?window=${encodeURIComponent(state.window)}`;
      showToast("正在下载高管 Markdown 简报...");
    });

    $("btnOpenSettings").addEventListener("click", openSettingsDrawer);
    $("btnCloseSettings").addEventListener("click", () => $("settingsDrawer").classList.add("hidden"));
    $("settingsDrawer").addEventListener("click", (e) => {
      if (e.target === $("settingsDrawer")) $("settingsDrawer").classList.add("hidden");
    });

    $("thresholdsForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (state.role !== "admin") return;
      const payload = {};
      document.querySelectorAll("#thresholdsGrid input[data-key]").forEach((inp) => {
        payload[inp.dataset.key] = Number(inp.value);
      });
      try {
        await apiFetch("/api/settings/thresholds", { method: "PUT", body: JSON.stringify(payload) });
        showToast("诊断阈值已保存，正在重算问题清单...");
        await loadDashboard();
      } catch (err) {
        showToast("保存失败：" + err.message);
      }
    });

    $("webhookForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await apiFetch("/api/settings/webhook", {
          method: "PUT",
          body: JSON.stringify({
            provider: $("whProvider").value,
            url: $("whUrl").value.trim(),
            enabled: $("whEnabled").checked,
            notify_on_daily_sync: true,
            only_when_critical: $("whOnlyCritical").checked,
          }),
        });
        showToast("Webhook 通知配置已保存");
      } catch (err) {
        showToast("保存 Webhook 失败：" + err.message);
      }
    });

    $("btnTestWebhook").addEventListener("click", async () => {
      try {
        const res = await apiFetch("/api/settings/webhook/test", {
          method: "POST",
          body: JSON.stringify({ provider: $("whProvider").value, url: $("whUrl").value.trim() }),
        });
        if (res.ok) showToast("测试通知发送成功，请在群内查收！");
        else showToast("发送失败：" + (res.error || "请检查 URL"));
      } catch (err) {
        showToast("测试失败：" + err.message);
      }
    });
  }

  function switchTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll(".nav-tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tabName));
    document.querySelectorAll(".tab-view").forEach((v) => v.classList.toggle("hidden", v.id !== `tab-${tabName}`));
    renderCurrentTab();
  }

  async function checkSyncPolling(forceStart = false) {
    if (IS_OFFLINE) return;
    try {
      const st = await apiFetch("/api/sync/status");
      const banner = $("syncProgressBanner");
      if (st.running || forceStart) {
        banner.classList.remove("hidden");
        banner.textContent = `正在从企业 MCP 同步 DELLA 最新数据：${st.current_step || "初始化连接..."}（完成后自动刷新看板）`;
        $("btnRefresh").disabled = true;
        $("refreshBtnText").textContent = "同步中...";
        clearTimeout(state.syncPollTimer);
        state.syncPollTimer = setTimeout(async () => {
          const next = await apiFetch("/api/sync/status");
          if (next.running) {
            checkSyncPolling(true);
          } else {
            banner.classList.add("hidden");
            $("btnRefresh").disabled = false;
            $("refreshBtnText").textContent = "一键刷新";
            showToast("DELLA 最新数据同步完成");
            await loadDashboard();
          }
        }, 2500);
      } else {
        banner.classList.add("hidden");
        $("btnRefresh").disabled = false;
        $("refreshBtnText").textContent = "一键刷新";
      }
    } catch {}
  }

  // ---------- Render Meta & Pulse ----------
  function renderAllMeta() {
    const d = state.data;
    if (!d) return;
    const m = d.meta || {};
    $("metaDateRange").textContent = `美西闭日口径：${m.date_start || "—"} ~ ${m.date_end || "—"} (${m.window_label || ""})`;
    $("metaLastSync").textContent = `最近更新：${fmtLocalTime(m.last_sync_utc)}（本地时间）`;

    const diag = d.diagnostics || {};
    const badge = $("navDiagBadge");
    if (diag.total_count > 0) {
      badge.textContent = diag.critical_count > 0 ? `${diag.critical_count} 高危` : `${diag.total_count}`;
      badge.classList.remove("hidden");
    } else {
      badge.classList.add("hidden");
    }

    const opsSum = d.ops_audit?.summary || {};
    const opsBadge = $("navOpsBadge");
    if (opsBadge) {
      if (opsSum.negative_count > 0) {
        opsBadge.textContent = `${opsSum.negative_count} 走弱`;
        opsBadge.classList.remove("hidden");
      } else {
        opsBadge.classList.add("hidden");
      }
    }

    const p = d.pulse || {};
    $("pulseDateTag").textContent = `今日盘中暂定 · ${p.metric_date_pacific || "PT"}`;
    if (p.available) {
      const items = [
        `<span class="pulse-item">三平台今日花费<strong>${fmtUSD(p.total_ad_spend_usd, 2)}</strong></span>`,
        `<span class="pulse-item">Google<strong>${fmtUSD(p.google_spend_usd, 2)}</strong></span>`,
        `<span class="pulse-item">Meta双户<strong>${fmtUSD(p.meta_spend_usd, 2)}</strong></span>`,
        `<span class="pulse-item">Bing<strong>${fmtUSD(p.bing_spend_usd, 2)}</strong></span>`,
      ];
      if (p.shopify_net_sales_usd !== null && p.shopify_net_sales_usd !== undefined) {
        items.unshift(`<span class="pulse-item">Shopify 今日净销<strong>${fmtUSD(p.shopify_net_sales_usd, 0)}</strong></span>`);
      }
      $("pulseMetrics").innerHTML = items.join("");
      $("pulseNotice").textContent = `观测时间 ${fmtLocalTime(p.observed_at_utc)} · 盘中不含转化/ROAS，请以闭日数据复盘`;
    } else {
      $("pulseMetrics").innerHTML = `<span class="pulse-item">暂无盘中暂定快照，请点击「一键刷新」获取</span>`;
    }
  }

  function renderCurrentTab() {
    if (!state.data) return;
    if (!state.data.meta?.has_data) {
      const emptyHtml = `<div class="panel"><div class="empty-state">本地尚无同步数据，请使用管理员口令点击右上角 <strong>「一键刷新」</strong> 拉取 DELLA 实时企业数据。</div></div>`;
      $(`tab-${state.activeTab}`).innerHTML = emptyHtml;
      return;
    }
    switch (state.activeTab) {
      case "overview":
        renderOverview();
        break;
      case "ads":
        renderAds();
        break;
      case "ops":
        renderOpsTab();
        break;
      case "traffic":
        renderTraffic();
        break;
      case "seo":
        renderSeo();
        break;
      case "extended":
        renderExtended();
        break;
      case "diagnostics":
        renderDiagnosticsTab();
        break;
    }
  }

  // ---------- Shared Issue Card Renderer ----------
  function renderIssueCards(issues, prefix = "iss") {
    if (!issues || !issues.length) {
      return `<div class="empty-state">当前窗口与阈值下未检出显著异常，各项指标健康运行。</div>`;
    }
    return `<div class="issue-list">
      ${issues
        .map((iss, idx) => {
          const detId = `${prefix}-det-${idx}`;
          const sevText = iss.severity === "critical" ? "高危" : "关注";
          const hasTable = iss.table_rows && iss.table_rows.length > 0;
          const copyBtn =
            iss.copy_list && iss.copy_list.length
              ? `<button class="btn btn-sm" onclick="window.__copyIssueList(${JSON.stringify(iss.copy_list).replace(/"/g, "&quot;")})">一键复制词表 (${iss.copy_list.length})</button>`
              : "";
          return `
            <div class="issue-item ${esc(iss.severity)}">
              <div class="issue-head" onclick="document.getElementById('${detId}').classList.toggle('hidden')">
                <div>
                  <div class="issue-badges">
                    <span class="sev-badge ${esc(iss.severity)}">${sevText}</span>
                    <span class="cat-badge">${esc(iss.category_label)}</span>
                    ${iss.metric_badge ? `<span class="tag">${esc(iss.metric_badge)}</span>` : ""}
                  </div>
                  <div class="issue-title">${esc(iss.title)}</div>
                  <div class="issue-impact">${esc(iss.impact_summary)}</div>
                </div>
                <span class="btn btn-ghost btn-sm">明细 ▾</span>
              </div>
              <div id="${detId}" class="issue-detail hidden">
                <div class="issue-action" style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
                  <span><strong>行动建议：</strong>${esc(iss.recommendation)}</span>
                  ${copyBtn}
                </div>
                ${
                  hasTable
                    ? `<div class="table-wrap"><table class="data-table">
                        <thead><tr>${iss.table_columns.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead>
                        <tbody>${iss.table_rows
                          .map((r) => `<tr>${r.map((cell) => `<td>${esc(cell)}</td>`).join("")}</tr>`)
                          .join("")}</tbody>
                      </table></div>`
                    : ""
                }
              </div>
            </div>`;
        })
        .join("")}
    </div>`;
  }

  window.__copyIssueList = function (arr) {
    const txt = (arr || []).join("\n");
    if (navigator.clipboard) {
      navigator.clipboard.writeText(txt).then(() => showToast(`已复制 ${arr.length} 条记录到剪贴板`));
    } else {
      showToast("当前浏览器不支持自动复制");
    }
  };

  // ========================================================================
  // TAB 1: 经营总览 (Executive Overview)
  // ========================================================================
  function renderOverview() {
    const d = state.data;
    const m = d.meta;
    const k = d.overview.kpis;
    const diag = d.diagnostics;
    const topIssues = (diag.issues || []).slice(0, 4);
    const ms = d.overview.monthly_series || [];

    $("tab-overview").innerHTML = `
      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label"><span>官网净销售额</span>${deltaBadge(k.revenue.delta_pct)}</div>
          <div class="kpi-value">${fmtUSD(k.revenue.value, 0)}</div>
          <div class="kpi-sub">${esc(k.revenue.sub)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label"><span>三平台广告花费</span>${deltaBadge(k.ad_spend.delta_pct, true)}</div>
          <div class="kpi-value">${fmtUSD(k.ad_spend.value, 0)}</div>
          <div class="kpi-sub">${esc(k.ad_spend.sub)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label"><span>全站综合 MER</span>${deltaBadge(k.mer.delta_pct)}</div>
          <div class="kpi-value">${fmtRoas(k.mer.value)}</div>
          <div class="kpi-sub">${esc(k.mer.sub)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label"><span>整站会话 Sessions</span>${deltaBadge(k.sessions.delta_pct)}</div>
          <div class="kpi-value">${fmtInt(k.sessions.value)}</div>
          <div class="kpi-sub">${esc(k.sessions.sub)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label"><span>归因订单数</span>${deltaBadge(k.orders.delta_pct)}</div>
          <div class="kpi-value">${fmtInt(k.orders.value)}</div>
          <div class="kpi-sub">${esc(k.orders.sub)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label"><span>非付费流量占比</span>${deltaBadge(k.non_paid_share.delta_pct)}</div>
          <div class="kpi-value">${fmtPct(k.non_paid_share.value, 1)}</div>
          <div class="kpi-sub">${esc(k.non_paid_share.sub)}</div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">高管核心问题预警 — ${esc(m.window_label)}（🔴 高危 ${diag.critical_count} · 🟡 关注 ${diag.warning_count}）</h2>
            <div class="panel-sub">严格按当前所选区间（${esc(m.date_start)} ~ ${esc(m.date_end)}）自动扫描广告浪费、漏斗分配、环比异动、SEO 与页面流失</div>
          </div>
          <button class="btn btn-sm" id="btnGoDiagAll">查看全部 ${diag.total_count} 项诊断 →</button>
        </div>
        <div class="panel-body">
          ${renderIssueCards(topIssues, "ov")}
        </div>
      </div>

      <div class="grid-3-2">
        <div class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">每日营收、广告花费与 MER 走势（${esc(m.window_label)}）</h2>
              <div class="panel-sub">Attribuly 日级归因收入 vs 三平台原生花费；橙点标示当日存在 Google Ads / 官网变更</div>
            </div>
          </div>
          <div class="panel-body"><div id="chartOvMain" class="chart-box"></div></div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">全站渠道收入结构与环比（${esc(m.window_label)}）</h2>
              <div class="panel-sub">Attribuly 末次点击归因收入与原生广告花费对账</div>
            </div>
          </div>
          <div class="panel-body">
            <div class="table-wrap" style="max-height:310px;overflow-y:auto;">
              <table class="data-table">
                <thead>
                  <tr><th>渠道</th><th class="num">归因收入</th><th class="num">环比</th><th class="num">订单</th><th class="num">ROAS</th></tr>
                </thead>
                <tbody>
                  ${(d.overview.channel_mix || [])
                    .slice(0, 12)
                    .map(
                      (c) => `<tr>
                        <td><strong>${esc(c.label)}</strong></td>
                        <td class="num">${fmtUSD(c.revenue, 0)}</td>
                        <td class="num">${deltaBadge(c.revenue_delta_pct)}</td>
                        <td class="num">${fmtInt(c.orders)}</td>
                        <td class="num">${c.roas !== null ? fmtRoas(c.roas) : "—"}</td>
                      </tr>`
                    )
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
            <h2 class="panel-title">月度经营趋势：独立站净销量 vs 三平台月度真实花费（含 Meta 国内+美国双户合计）与自然搜索</h2>
            <div class="panel-sub">实时拉取 Google Ads、Meta 国内户（极捷孚）+ 美国户（Della）双户合计、Bing Ads 月度真实花费</div>
          </div>
        </div>
        <div class="panel-body">
          <div id="chartOvMonthly" class="chart-box-sm" style="margin-bottom:16px;"></div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>月份</th>
                  <th class="num">Shopify 净销量</th>
                  <th class="num">Google 月花费</th>
                  <th class="num">Meta 国内户</th>
                  <th class="num">Meta 美国户</th>
                  <th class="num">Meta 双户合计</th>
                  <th class="num">Bing 月花费</th>
                  <th class="num">三平台总花费</th>
                  <th class="num">GSC 自然点击</th>
                </tr>
              </thead>
              <tbody>
                ${ms
                  .slice()
                  .reverse()
                  .map(
                    (r) => `<tr>
                      <td class="mono"><strong>${esc(r.month)}</strong></td>
                      <td class="num">${r.net_items_sold ? fmtInt(r.net_items_sold) + " 件" : "—"}</td>
                      <td class="num">${fmtUSD(r.google_spend, 0)}</td>
                      <td class="num">${fmtUSD(r.meta_cn_spend, 0)}</td>
                      <td class="num">${fmtUSD(r.meta_us_spend, 0)}</td>
                      <td class="num"><strong>${fmtUSD(r.meta_total_spend, 0)}</strong></td>
                      <td class="num">${fmtUSD(r.bing_spend, 0)}</td>
                      <td class="num"><strong>${fmtUSD(r.total_ad_spend, 0)}</strong></td>
                      <td class="num">${fmtInt(r.gsc_clicks)}</td>
                    </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    $("btnGoDiagAll")?.addEventListener("click", () => switchTab("diagnostics"));

    const pal = chartPalette();
    const trend = d.overview.daily_trend || [];
    const dates = trend.map((r) => r.date.slice(5));
    const changeMarks = trend
      .map((r, idx) =>
        r.google_changes >= 5 || r.has_site_change
          ? {
              name: r.has_site_change ? "官网改版" : "广告大改",
              coord: [idx, r.revenue],
              value: r.has_site_change ? "改版" : `${r.google_changes}改`,
              itemStyle: { color: pal.amber },
            }
          : null
      )
      .filter(Boolean);

    mountChart("chartOvMain", {
      tooltip: { trigger: "axis" },
      legend: { data: ["日归因收入 ($)", "Google 花费", "Meta 双户花费", "Bing 花费", "综合 MER (x)"], textStyle: { color: pal.text }, bottom: 0 },
      grid: { left: 58, right: 52, top: 34, bottom: 48 },
      xAxis: { type: "category", data: dates, axisLabel: { color: pal.text }, axisLine: { lineStyle: { color: pal.grid } } },
      yAxis: [
        { type: "value", name: "USD", nameTextStyle: { color: pal.muted }, axisLabel: { color: pal.text, formatter: (v) => (v >= 1000 ? (v / 1000).toFixed(0) + "k" : v) }, splitLine: { lineStyle: { color: pal.grid } } },
        { type: "value", name: "MER", nameTextStyle: { color: pal.muted }, axisLabel: { color: pal.text, formatter: "{value}x" }, splitLine: { show: false } },
      ],
      series: [
        { name: "Google 花费", type: "bar", stack: "spend", data: trend.map((r) => r.google_spend), itemStyle: { color: pal.teal, opacity: 0.85 }, barMaxWidth: 18 },
        { name: "Meta 双户花费", type: "bar", stack: "spend", data: trend.map((r) => r.meta_spend), itemStyle: { color: pal.cobalt, opacity: 0.85 }, barMaxWidth: 18 },
        { name: "Bing 花费", type: "bar", stack: "spend", data: trend.map((r) => r.bing_spend), itemStyle: { color: pal.amber, opacity: 0.85 }, barMaxWidth: 18 },
        {
          name: "日归因收入 ($)",
          type: "line",
          smooth: 0.25,
          data: trend.map((r) => r.revenue),
          lineStyle: { width: 2.5, color: pal.green },
          itemStyle: { color: pal.green },
          markPoint: { symbolSize: 28, label: { fontSize: 10 }, data: changeMarks.slice(-8) },
        },
        { name: "综合 MER (x)", type: "line", yAxisIndex: 1, smooth: 0.25, data: trend.map((r) => r.mer), lineStyle: { width: 2, type: "dashed", color: pal.indigo }, itemStyle: { color: pal.indigo } },
      ],
    });

    mountChart("chartOvMonthly", {
      tooltip: { trigger: "axis" },
      legend: { data: ["Shopify 净销量 (件)", "Google 月花费 ($)", "Meta 双户总月花费 ($)", "Bing 月花费 ($)", "GSC 自然点击"], textStyle: { color: pal.text }, bottom: 0 },
      grid: { left: 56, right: 56, top: 34, bottom: 48 },
      xAxis: { type: "category", data: ms.map((r) => r.month), axisLabel: { color: pal.text } },
      yAxis: [
        { type: "value", name: "件数/点击", axisLabel: { color: pal.text }, splitLine: { lineStyle: { color: pal.grid } } },
        { type: "value", name: "花费 USD", axisLabel: { color: pal.text, formatter: (v) => (v / 1000).toFixed(0) + "k" }, splitLine: { show: false } },
      ],
      series: [
        { name: "Shopify 净销量 (件)", type: "bar", data: ms.map((r) => r.net_items_sold), itemStyle: { color: pal.slate, opacity: 0.35, borderRadius: [4, 4, 0, 0] }, barMaxWidth: 26 },
        { name: "GSC 自然点击", type: "line", smooth: 0.25, data: ms.map((r) => r.gsc_clicks), lineStyle: { color: pal.green, width: 2 }, itemStyle: { color: pal.green } },
        { name: "Google 月花费 ($)", type: "line", yAxisIndex: 1, smooth: 0.25, data: ms.map((r) => r.google_spend), lineStyle: { color: pal.teal, width: 2.5 }, itemStyle: { color: pal.teal } },
        { name: "Meta 双户总月花费 ($)", type: "line", yAxisIndex: 1, smooth: 0.25, data: ms.map((r) => r.meta_total_spend), lineStyle: { color: pal.cobalt, width: 2.5 }, itemStyle: { color: pal.cobalt } },
        { name: "Bing 月花费 ($)", type: "line", yAxisIndex: 1, smooth: 0.25, data: ms.map((r) => r.bing_spend), lineStyle: { color: pal.amber, width: 2, type: "dashed" }, itemStyle: { color: pal.amber } },
      ],
    });
  }

  // ========================================================================
  // TAB 2: 广告与归因 (TOF/MOF/BOF + Category/SKU/Single-Multi + Landing Pages)
  // ========================================================================
  function renderAds() {
    const m = state.data.meta;
    const a = state.data.ads;
    const rec = a.attribution.reconciliation || [];
    const align = a.attribution.align_v2 || {};
    const funnelAlloc = a.google.funnel_allocation || [];

    const activePB = state.prodPlatform === "meta" ? a.meta.product_breakdown : a.google.product_breakdown;
    const cats = activePB?.by_category || [];
    if (!state.prodCategory || !cats.some((c) => c.category === state.prodCategory)) {
      state.prodCategory = cats.length ? cats[0].category : null;
    }
    const activeCatObj = cats.find((c) => c.category === state.prodCategory) || cats[0] || null;
    const smList = activePB?.single_vs_multi || [];

    const msa = a.meta.structure_analysis || {};
    const msaAccts = msa.accounts || [];
    const msaFormats = msa.format_breakdown || [];
    const msaInsights = msa.insights || [];
    const msaCreativesAll = msa.creatives || [];
    const msaCampsAll = msa.campaign_structure || [];
    const msaAdLibUrl =
      msa.ad_library_url ||
      "https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=US&search_type=page&view_all_page_id=454731388043282";

    const filteredMetaCreatives = msaCreativesAll.filter((cr) => {
      if (state.metaCreativeFilter === "new") return cr.is_new;
      if (state.metaCreativeFilter === "video") return String(cr.format || "").includes("视频");
      if (state.metaCreativeFilter === "image") return String(cr.format || "").includes("图片");
      if (state.metaCreativeFilter === "catalog") return String(cr.format || "").includes("目录");
      return true;
    });

    const filteredMetaCamps = msaCampsAll.filter((c) => {
      if (state.metaCampFilter === "国内户" || state.metaCampFilter === "美国户") return c.region === state.metaCampFilter;
      if (state.metaCampFilter === "BOF" || state.metaCampFilter === "MOF" || state.metaCampFilter === "TOF") {
        return c.funnel_stage === state.metaCampFilter;
      }
      return true;
    });

    const fmtBadge = (f) => {
      const s = String(f || "");
      if (s.includes("视频")) return `<span class="tag info">视频/UGC</span>`;
      if (s.includes("图片")) return `<span class="tag ok">图片/静图</span>`;
      if (s.includes("目录")) return `<span class="tag warn">目录/轮播</span>`;
      return `<span class="tag">${esc(s || "其他")}</span>`;
    };

    const stageBadge = (st) => {
      if (st === "TOF") return `<span class="tag warn">TOF</span>`;
      if (st === "MOF") return `<span class="tag info">MOF</span>`;
      return `<span class="tag ok">BOF</span>`;
    };

    $("tab-ads").innerHTML = `
      <div class="notice-banner">
        当前广告与归因视图严格同步所选窗口：<strong>${esc(m.window_label)}（${esc(m.date_start)} ~ ${esc(m.date_end)} PT）</strong>。Meta 总花费为国内户（极捷孚）+ 美国户（Della）双户合计 <strong>${fmtUSD(a.meta.total_spend, 2)}</strong>。
      </div>

      <!-- 1. Google Ads TOF / MOF / BOF 投放漏斗预算分配 -->
      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">Google Ads 投放漏斗预算分配与效能评估 — TOF / MOF / BOF（${esc(m.window_label)}）</h2>
            <div class="panel-sub">判断投手预算配比是否合理：TOF（VVC/VRC 视频拉新）· MOF（Demand Gen 需求开发）· BOF（Search / PMax / Shopping 转化收割）；点击行可展开旗下系列</div>
          </div>
          <span class="tag">Google ${esc(m.window_label)}总花费 ${fmtUSD(a.google.totals.spend, 0)} · 总 ROAS ${fmtRoas(a.google.totals.roas)}</span>
        </div>
        <div class="panel-body">
          <div class="grid-2-3" style="margin-bottom:0;">
            <div id="chartGoogleFunnel" class="chart-box-sm"></div>
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>漏斗层级</th>
                    <th class="num">系列数</th>
                    <th class="num">预算消耗</th>
                    <th class="num">花费占比</th>
                    <th class="num">转化价值</th>
                    <th class="num">价值占比</th>
                    <th class="num">ROAS</th>
                    <th class="num">转化</th>
                  </tr>
                </thead>
                <tbody>
                  ${funnelAlloc
                    .map((f, idx) => {
                      const cls = f.stage === "TOF" ? "warn" : f.roas < 2.0 ? "bad" : f.roas >= 4.0 ? "ok" : "";
                      return `
                        <tr style="cursor:pointer;" onclick="document.getElementById('gfun-sub-${idx}').classList.toggle('hidden')">
                          <td><strong>${esc(f.label)}</strong><div class="panel-sub">${esc(f.desc)}</div></td>
                          <td class="num">${f.campaign_count} ▾</td>
                          <td class="num"><strong>${fmtUSD(f.spend, 0)}</strong></td>
                          <td class="num"><span class="tag">${fmtPct(f.spend_share_pct, 1)}</span></td>
                          <td class="num">${fmtUSD(f.revenue, 0)}</td>
                          <td class="num">${fmtPct(f.revenue_share_pct, 1)}</td>
                          <td class="num"><span class="tag ${cls}">${fmtRoas(f.roas)}</span></td>
                          <td class="num">${f.conversions}</td>
                        </tr>
                        <tr id="gfun-sub-${idx}" class="hidden">
                          <td colspan="8" style="background:var(--bg-subtle);padding:10px 14px;">
                            <div class="panel-sub" style="margin-bottom:6px;"><strong>${esc(f.stage)} 下属主要投放系列（按花费降序）：</strong></div>
                            <div class="table-wrap">
                              <table class="data-table">
                                <thead><tr><th>系列名称</th><th>类型</th><th class="num">花费</th><th class="num">转化价值</th><th class="num">ROAS</th></tr></thead>
                                <tbody>
                                  ${(f.campaigns || [])
                                    .slice(0, 10)
                                    .map(
                                      (c) => `<tr>
                                        <td class="cell-trunc" title="${esc(c.name)}">${esc(c.name)}</td>
                                        <td><span class="tag">${esc(c.channel_type)}</span></td>
                                        <td class="num">${fmtUSD(c.spend, 0)}</td>
                                        <td class="num">${fmtUSD(c.revenue, 0)}</td>
                                        <td class="num">${fmtRoas(c.roas)}</td>
                                      </tr>`
                                    )
                                    .join("")}
                                </tbody>
                              </table>
                            </div>
                          </td>
                        </tr>`;
                    })
                    .join("")}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      <!-- 2. Google & Meta 品类预算拆解 + 单品 vs 多品花费 + 每品类 Top 20 SKU -->
      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">投放品类预算拆解 · 单品 vs 多品花费 · 每品类 Top 20 SKU（${esc(m.window_label)}）</h2>
            <div class="panel-sub">${esc(activePB?.coverage_note || "")}</div>
          </div>
          <div class="window-segmented" id="prodPlatformSwitch">
            <button class="window-btn ${state.prodPlatform === "google" ? "active" : ""}" data-plat="google">Google Ads 品类/SKU</button>
            <button class="window-btn ${state.prodPlatform === "meta" ? "active" : ""}" data-plat="meta">Meta Ads 品类/SKU (国内户目录)</button>
          </div>
        </div>
        <div class="panel-body">
          <!-- 单品 vs 多品 花费对比 -->
          <div class="kpi-grid kpi-grid-4" style="margin-bottom:14px;">
            <div class="kpi-card">
              <div class="kpi-label"><span>商品级总投放花费</span><span class="tag">${activePB?.sku_count || 0} 个 SKU</span></div>
              <div class="kpi-value">${fmtUSD(activePB?.total_spend || 0, 0)}</div>
              <div class="kpi-sub">商品转化额 ${fmtUSD(activePB?.total_revenue || 0, 0)} · ROAS ${fmtRoas(activePB?.total_roas || 0)}</div>
            </div>
            ${smList
              .slice(0, 3)
              .map(
                (sm) => `<div class="kpi-card">
                  <div class="kpi-label"><span>${esc(sm.type)}</span><span class="tag">${fmtPct(sm.spend_share_pct, 1)}</span></div>
                  <div class="kpi-value">${fmtUSD(sm.spend, 0)}</div>
                  <div class="kpi-sub">${sm.sku_count} SKU · 转化额 ${fmtUSD(sm.revenue, 0)} · ROAS ${fmtRoas(sm.roas)}</div>
                </div>`
              )
              .join("")}
          </div>

          <div class="grid-2-3" style="margin-bottom:0;">
            <div>
              <h4 style="margin:0 0 8px;font-size:13px;color:var(--ink-secondary);">各品类实际投放预算与表现（点击品类切换右侧 Top 20 SKU）</h4>
              <div class="table-wrap" style="max-height:380px;overflow-y:auto;">
                <table class="data-table">
                  <thead>
                    <tr><th>品类</th><th class="num">花费</th><th class="num">预算占比</th><th class="num">转化额</th><th class="num">ROAS</th><th class="num">SKU数</th></tr>
                  </thead>
                  <tbody>
                    ${cats
                      .map((c) => {
                        const isAct = activeCatObj && c.category === activeCatObj.category;
                        const roasCls = c.spend >= 500 && c.roas < 2.0 ? "bad" : c.roas >= 4.0 ? "ok" : "";
                        return `<tr style="cursor:pointer;${isAct ? "background:var(--accent-soft);" : ""}" class="cat-select-row" data-cat="${esc(c.category)}">
                          <td><strong>${esc(c.category)}</strong></td>
                          <td class="num"><strong>${fmtUSD(c.spend, 0)}</strong></td>
                          <td class="num">${fmtPct(c.spend_share_pct, 1)}</td>
                          <td class="num">${fmtUSD(c.revenue, 0)}</td>
                          <td class="num"><span class="tag ${roasCls}">${fmtRoas(c.roas)}</span></td>
                          <td class="num">${c.sku_count}</td>
                        </tr>`;
                      })
                      .join("")}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:6px;">
                <h4 style="margin:0;font-size:13px;color:var(--ink-secondary);">
                  「${esc(activeCatObj?.category || "—")}」表现最佳前 20 SKU（按转化额与花费综合排序）
                </h4>
                <span class="tag">${activeCatObj ? `品类总花费 ${fmtUSD(activeCatObj.spend, 0)} · ROAS ${fmtRoas(activeCatObj.roas)}` : ""}</span>
              </div>
              <div class="table-wrap" style="max-height:380px;overflow-y:auto;">
                <table class="data-table">
                  <thead>
                    <tr><th>#</th><th>SKU / 商品名称</th><th>类型</th><th class="num">花费</th><th class="num">转化价值</th><th class="num">ROAS</th><th class="num">转化</th></tr>
                  </thead>
                  <tbody>
                    ${(activeCatObj?.top_skus || [])
                      .map((sku, idx) => {
                        const isMulti = String(sku.single_multi || "").includes("多品");
                        const rCls = sku.spend >= 200 && sku.roas < 2.0 ? "bad" : sku.roas >= 4.0 ? "ok" : "";
                        return `<tr>
                          <td>${idx + 1}</td>
                          <td class="cell-trunc" style="max-width:260px;" title="${esc(sku.item_id + " | " + sku.title)}">
                            <span class="mono" style="color:var(--ink-muted);">${esc(sku.item_id)}</span><br/>
                            <span>${esc(sku.title)}</span>
                          </td>
                          <td><span class="tag ${isMulti ? "warn" : ""}">${isMulti ? "多品" : sku.single_multi.includes("配件") ? "配件" : "单品"}</span></td>
                          <td class="num">${fmtUSD(sku.spend, 0)}</td>
                          <td class="num"><strong>${fmtUSD(sku.revenue, 0)}</strong></td>
                          <td class="num"><span class="tag ${rCls}">${fmtRoas(sku.roas)}</span></td>
                          <td class="num">${sku.conversions}</td>
                        </tr>`;
                      })
                      .join("") || `<tr><td colspan="7" class="empty-state">该品类暂无商品级投放数据</td></tr>`}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 3. Google & Meta 广告投放落地页与转化价值 -->
      <div class="grid-2">
        <div class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">Google Ads 投放落地页与转化价值（${esc(m.window_label)}）</h2>
              <div class="panel-sub">按花费排序，直观看每个落地页带来的实际转化价值与 ROAS</div>
            </div>
          </div>
          <div class="panel-body">
            <div class="table-wrap" style="max-height:320px;overflow-y:auto;">
              <table class="data-table">
                <thead><tr><th>Google 广告落地页</th><th class="num">花费</th><th class="num">点击</th><th class="num">转化数</th><th class="num">转化价值</th><th class="num">ROAS</th></tr></thead>
                <tbody>
                  ${(a.google.landing_pages || [])
                    .slice(0, 20)
                    .map((lp) => {
                      const cls = lp.spend >= 200 && lp.roas < 2.0 ? "bad" : lp.roas >= 4.0 ? "ok" : "";
                      return `<tr>
                        <td class="cell-trunc mono" title="${esc(lp.path)}">${esc(lp.path)}</td>
                        <td class="num">${fmtUSD(lp.spend, 0)}</td>
                        <td class="num">${fmtInt(lp.clicks)}</td>
                        <td class="num">${lp.conversions}</td>
                        <td class="num"><strong>${fmtUSD(lp.revenue, 0)}</strong></td>
                        <td class="num"><span class="tag ${cls}">${fmtRoas(lp.roas)}</span></td>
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
              <h2 class="panel-title">全站付费 / Meta 落地页转化价值（Attribuly ${esc(m.window_label)}）</h2>
              <div class="panel-sub">含第一方实付归因转化价值（conversion_value）与广告平台自报转化价值</div>
            </div>
          </div>
          <div class="panel-body">
            <div class="table-wrap" style="max-height:320px;overflow-y:auto;">
              <table class="data-table">
                <thead><tr><th>投放落地页路径</th><th class="num">点击</th><th class="num">归因订单</th><th class="num">新客单</th><th class="num">实付转化价值</th><th class="num">平台广告转化额</th></tr></thead>
                <tbody>
                  ${(a.attribution.landing_pages || [])
                    .slice(0, 20)
                    .map(
                      (lp) => `<tr>
                        <td class="cell-trunc mono" title="${esc(lp.path)}">${esc(lp.path)}</td>
                        <td class="num">${fmtInt(lp.clicks)}</td>
                        <td class="num">${fmtInt(lp.orders)}</td>
                        <td class="num">${fmtInt(lp.new_customer_orders)}</td>
                        <td class="num"><strong>${fmtUSD(lp.conversion_value, 0)}</strong></td>
                        <td class="num">${fmtUSD(lp.ad_conversion_value, 0)}</td>
                      </tr>`
                    )
                    .join("")}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      <!-- 4. 双口径归因对账 -->
      <div class="grid-2">
        <div class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">双口径 ROAS 对照：平台官方自报 vs Attribuly 归因（${esc(m.window_label)}）</h2>
              <div class="panel-sub">快速识别各平台自报归因水分与真实新客产出</div>
            </div>
          </div>
          <div class="panel-body"><div id="chartAdsReconcile" class="chart-box-sm"></div></div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">三平台花费与归因对账明细（${esc(m.window_label)}）</h2>
              <div class="panel-sub">采用平台原生花费防止跨品牌账户污染；Meta 为国内+美国双户合计</div>
            </div>
          </div>
          <div class="panel-body">
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr><th>渠道</th><th class="num">原生花费</th><th class="num">平台自报 ROAS</th><th class="num">Attribuly 归因额</th><th class="num">Attribuly ROAS</th><th class="num">新客单</th></tr>
                </thead>
                <tbody>
                  ${rec
                    .map((r) => {
                      const gap = r.attribuly_roas > 0 && r.platform_roas / r.attribuly_roas >= 1.5;
                      return `<tr>
                        <td><strong>${esc(r.label)}</strong>${r.meta_1d_view_revenue ? `<div class="panel-sub">1d_view: ${fmtUSD(r.meta_1d_view_revenue, 0)}</div>` : ""}</td>
                        <td class="num">${fmtUSD(r.native_spend, 0)}</td>
                        <td class="num"><span class="tag ${gap ? "warn" : ""}">${fmtRoas(r.platform_roas)}</span></td>
                        <td class="num">${fmtUSD(r.attribuly_revenue, 0)}</td>
                        <td class="num"><strong>${fmtRoas(r.attribuly_roas)}</strong></td>
                        <td class="num">${fmtInt(r.new_customer_orders)}</td>
                      </tr>`;
                    })
                    .join("")}
                </tbody>
              </table>
            </div>
            ${
              align.available
                ? `<div class="notice-banner" style="margin-top:12px;margin-bottom:0;">
                    <strong>Align 自研归因 v2</strong>（封存区间 ${esc(align.date_start)} ~ ${esc(align.date_end)}，共 ${fmtInt(align.totals?.exported_distinct_orders)} 单 / ${fmtUSD(align.totals?.attributed_total_usd, 0)}）：
                    ${(align.channels || [])
                      .slice(0, 4)
                      .map((c) => `${esc(c.platform && c.channel && c.platform !== c.channel ? `${c.platform}/${c.channel}` : (c.platform || c.channel))} ${fmtUSD(c.revenue, 0)} (${c.orders}单)`)
                      .join(" · ")}
                  </div>`
                : ""
            }
          </div>
        </div>
      </div>

      <!-- 5. Meta 双户漏斗结构 + 素材类型（视频/图片/目录）表现 + Meta Ad Library 一键直达 -->
      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">Meta 双户漏斗结构 · 素材类型（视频/图片/目录）与在投架构全景（${esc(m.window_label)}）</h2>
            <div class="panel-sub">${esc(msa.coverage_note || `国内户（极捷孚-7时区-01）+ 美国户（Della）双户合计 ${fmtUSD(a.meta.total_spend, 2)}`)}</div>
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <span class="tag">双户合计 ${fmtUSD(a.meta.total_spend, 0)} · ${msa.totals?.campaign_count || 0} 系列 / ${msa.totals?.ad_count || 0} 素材</span>
            <a class="btn btn-primary btn-sm" href="${esc(msaAdLibUrl)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;">
              打开 Meta Ad Library 实时看图/播视频 ↗
            </a>
          </div>
        </div>
        <div class="panel-body">
          ${
            msaInsights.length
              ? `<div class="meta-insights-grid">
                  ${msaInsights
                    .map(
                      (ins) => `<div class="meta-insight-card ${esc(ins.tone || "")}">
                        <span class="tag ${esc(ins.tone || "")}">${esc(ins.badge)}</span>
                        <div class="meta-insight-title">${esc(ins.title)}</div>
                        <div class="meta-insight-detail">${esc(ins.detail)}</div>
                      </div>`
                    )
                    .join("")}
                </div>`
              : ""
          }

          <!-- 5A. 双户漏斗结构卡片（国内户 100% BOF vs 美国户全漏斗） -->
          <div class="meta-acct-cards">
            ${msaAccts
              .map((ac) => {
                const fs = ac.funnel_split || [];
                const bof = fs.find((x) => x.stage === "BOF") || { spend_share_pct: 0, spend: 0, roas: 0, campaign_count: 0 };
                const mof = fs.find((x) => x.stage === "MOF") || { spend_share_pct: 0, spend: 0, roas: 0, campaign_count: 0 };
                const tof = fs.find((x) => x.stage === "TOF") || { spend_share_pct: 0, spend: 0, roas: 0, campaign_count: 0 };
                return `<div class="meta-acct-box">
                  <div class="meta-acct-head">
                    <div>
                      <strong>${esc(ac.region)} · ${esc(ac.name)}</strong>
                      <span class="tag" style="margin-left:6px;">占比 ${fmtPct(ac.spend_share_pct, 1)}</span>
                    </div>
                    <div class="mono" style="font-size:13px;">
                      <strong>${fmtUSD(ac.spend, 0)}</strong>
                      <span style="color:var(--ink-muted);margin-left:6px;">自报 ${fmtRoas(ac.roas)} · CPC ${fmtUSD(ac.cpc, 2)} · ${ac.campaign_count}系列/${ac.ad_count}素材</span>
                    </div>
                  </div>
                  <div class="meta-acct-role">${esc(ac.role_summary)}</div>
                  <div class="meta-funnel-bar" title="BOF ${fmtPct(bof.spend_share_pct, 1)} / MOF ${fmtPct(mof.spend_share_pct, 1)} / TOF ${fmtPct(tof.spend_share_pct, 1)}">
                    <div class="meta-funnel-seg-bof" style="width:${bof.spend_share_pct}%;"></div>
                    <div class="meta-funnel-seg-mof" style="width:${mof.spend_share_pct}%;"></div>
                    <div class="meta-funnel-seg-tof" style="width:${tof.spend_share_pct}%;"></div>
                  </div>
                  <div class="meta-funnel-legend">
                    <span><strong style="color:#2563eb;">● BOF</strong> ${fmtUSD(bof.spend, 0)} (${fmtPct(bof.spend_share_pct, 1)} · ${bof.campaign_count}系列 · ${fmtRoas(bof.roas)})</span>
                    <span><strong style="color:#14b8a6;">● MOF</strong> ${fmtUSD(mof.spend, 0)} (${fmtPct(mof.spend_share_pct, 1)} · ${mof.campaign_count}系列 · ${fmtRoas(mof.roas)})</span>
                    <span><strong style="color:#f59e0b;">● TOF</strong> ${fmtUSD(tof.spend, 0)} (${fmtPct(tof.spend_share_pct, 1)} · ${tof.campaign_count}系列 · ${fmtRoas(tof.roas)})</span>
                  </div>
                </div>`;
              })
              .join("")}
          </div>

          <!-- 5B. 素材类型（视频/UGC vs 图片/静态图 vs 目录/轮播）花费与自报 ROAS -->
          <div class="grid-2-3" style="margin-bottom:16px;">
            <div id="chartMetaFormats" class="chart-box-sm"></div>
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>素材形式</th>
                    <th class="num">国内户花费 (ROAS)</th>
                    <th class="num">美国户花费 (ROAS)</th>
                    <th class="num">双户合计</th>
                    <th class="num">花费占比</th>
                    <th class="num">合计自报 ROAS</th>
                  </tr>
                </thead>
                <tbody>
                  ${msaFormats
                    .map(
                      (fb) => `<tr>
                        <td>${fmtBadge(fb.format)} <span class="panel-sub" style="display:inline;margin-left:4px;">${fb.total_ads} 条</span></td>
                        <td class="num">${fmtUSD(fb.cn_spend, 0)} <span class="panel-sub" style="display:inline;">(${fmtRoas(fb.cn_roas)})</span></td>
                        <td class="num">${fmtUSD(fb.us_spend, 0)} <span class="panel-sub" style="display:inline;">(${fmtRoas(fb.us_roas)})</span></td>
                        <td class="num"><strong>${fmtUSD(fb.total_spend, 0)}</strong></td>
                        <td class="num"><span class="tag">${fmtPct(fb.total_share_pct, 1)}</span></td>
                        <td class="num"><strong>${fmtRoas(fb.total_roas)}</strong></td>
                      </tr>`
                    )
                    .join("") || `<tr><td colspan="6" class="empty-state">暂无素材形式汇总数据</td></tr>`}
                </tbody>
              </table>
            </div>
          </div>

          <!-- 5C. 交互子页签：近期上新与核心素材明细 / 双户全部系列结构 / 双户每日花费走势 -->
          <div class="meta-filter-bar">
            <div class="window-segmented" id="metaSubTabSwitch">
              <button class="window-btn ${state.metaSubTab === "creatives" ? "active" : ""}" data-sub="creatives">在投素材与近期上新 (${msaCreativesAll.length})</button>
              <button class="window-btn ${state.metaSubTab === "campaigns" ? "active" : ""}" data-sub="campaigns">双户系列结构全表 (${msaCampsAll.length})</button>
              <button class="window-btn ${state.metaSubTab === "daily" ? "active" : ""}" data-sub="daily">双户效率与每日花费走势</button>
            </div>

            ${
              state.metaSubTab === "creatives"
                ? `<div class="window-segmented" id="metaCreativeFilterSwitch">
                    <button class="window-btn ${state.metaCreativeFilter === "all" ? "active" : ""}" data-cf="all">全部素材</button>
                    <button class="window-btn ${state.metaCreativeFilter === "new" ? "active" : ""}" data-cf="new">近期上新</button>
                    <button class="window-btn ${state.metaCreativeFilter === "video" ? "active" : ""}" data-cf="video">视频/UGC</button>
                    <button class="window-btn ${state.metaCreativeFilter === "image" ? "active" : ""}" data-cf="image">图片/静图</button>
                    <button class="window-btn ${state.metaCreativeFilter === "catalog" ? "active" : ""}" data-cf="catalog">目录/轮播</button>
                  </div>`
                : state.metaSubTab === "campaigns"
                ? `<div class="window-segmented" id="metaCampFilterSwitch">
                    <button class="window-btn ${state.metaCampFilter === "all" ? "active" : ""}" data-mf="all">全部</button>
                    <button class="window-btn ${state.metaCampFilter === "国内户" ? "active" : ""}" data-mf="国内户">国内户</button>
                    <button class="window-btn ${state.metaCampFilter === "美国户" ? "active" : ""}" data-mf="美国户">美国户</button>
                    <button class="window-btn ${state.metaCampFilter === "BOF" ? "active" : ""}" data-mf="BOF">BOF</button>
                    <button class="window-btn ${state.metaCampFilter === "MOF" ? "active" : ""}" data-mf="MOF">MOF</button>
                    <button class="window-btn ${state.metaCampFilter === "TOF" ? "active" : ""}" data-mf="TOF">TOF</button>
                  </div>`
                : ""
            }
          </div>

          ${
            state.metaSubTab === "creatives"
              ? `<div class="table-wrap" style="max-height:400px;overflow-y:auto;">
                  <table class="data-table">
                    <thead>
                      <tr>
                        <th>账户</th>
                        <th>形式</th>
                        <th>漏斗</th>
                        <th>广告素材名称（所属系列）</th>
                        <th class="num">活跃期</th>
                        <th class="num">花费</th>
                        <th class="num">平台自报额</th>
                        <th class="num">自报 ROAS</th>
                        <th class="num">订单</th>
                        <th>状态诊断</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${filteredMetaCreatives
                        .slice(0, 60)
                        .map(
                          (cr) => `<tr>
                            <td><span class="tag">${esc(cr.region)}</span></td>
                            <td>${fmtBadge(cr.format)}</td>
                            <td>${stageBadge(cr.funnel_stage)}</td>
                            <td class="cell-trunc" style="max-width:340px;" title="${esc(cr.ad_name + " || " + cr.campaign_name)}">
                              <strong>${cr.is_new ? '<span class="tag warn" style="margin-right:4px;">新</span>' : ""}${esc(cr.ad_name)}</strong>
                              <div class="panel-sub">${esc(cr.campaign_name)}</div>
                            </td>
                            <td class="num mono" style="font-size:11.5px;">${esc(cr.first_date.slice(5))}~${esc(cr.last_date.slice(5))}</td>
                            <td class="num"><strong>${fmtUSD(cr.spend, 0)}</strong></td>
                            <td class="num">${fmtUSD(cr.revenue, 0)}</td>
                            <td class="num"><span class="tag ${cr.status_tone}">${fmtRoas(cr.roas)}</span></td>
                            <td class="num">${fmtInt(cr.purchases)}</td>
                            <td><span class="tag ${cr.status_tone}">${esc(cr.status_tag)}</span></td>
                          </tr>`
                        )
                        .join("") || `<tr><td colspan="10" class="empty-state">当前筛选条件下暂无在投素材</td></tr>`}
                    </tbody>
                  </table>
                </div>`
              : state.metaSubTab === "campaigns"
              ? `<div class="table-wrap" style="max-height:400px;overflow-y:auto;">
                  <table class="data-table">
                    <thead>
                      <tr>
                        <th>账户</th>
                        <th>漏斗</th>
                        <th>机制</th>
                        <th>系列名称</th>
                        <th>主打素材</th>
                        <th class="num">广告数</th>
                        <th class="num">花费 (户内占比)</th>
                        <th class="num">平台自报额</th>
                        <th class="num">自报 ROAS</th>
                        <th class="num">订单</th>
                        <th>结构诊断</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${filteredMetaCamps
                        .map(
                          (c) => `<tr>
                            <td><span class="tag">${esc(c.region)}</span></td>
                            <td>${stageBadge(c.funnel_stage)}</td>
                            <td><span class="tag">${esc(c.budget_mode)}</span></td>
                            <td class="cell-trunc" style="max-width:290px;" title="${esc(c.campaign_name)}"><strong>${esc(c.campaign_name)}</strong></td>
                            <td>${fmtBadge(c.primary_format)}</td>
                            <td class="num">${c.ad_count}</td>
                            <td class="num"><strong>${fmtUSD(c.spend, 0)}</strong> <span class="panel-sub" style="display:inline;">(${fmtPct(c.account_share_pct, 1)})</span></td>
                            <td class="num">${fmtUSD(c.revenue, 0)}</td>
                            <td class="num"><span class="tag ${c.diagnosis_tone}">${fmtRoas(c.roas)}</span></td>
                            <td class="num">${fmtInt(c.purchases)}</td>
                            <td><span class="tag ${c.diagnosis_tone}">${esc(c.diagnosis)}</span></td>
                          </tr>`
                        )
                        .join("") || `<tr><td colspan="11" class="empty-state">当前筛选条件下暂无系列数据</td></tr>`}
                    </tbody>
                  </table>
                </div>`
              : `<div class="grid-2" style="margin-bottom:0;">
                  <div class="table-wrap">
                    <table class="data-table">
                      <thead><tr><th>账户</th><th>区域</th><th class="num">${esc(m.window_label)}花费</th><th class="num">点击</th><th class="num">CTR</th><th class="num">CPC</th><th class="num">CPM</th></tr></thead>
                      <tbody>
                        ${(a.meta.accounts || [])
                          .map(
                            (ma) => `<tr>
                              <td><strong>${esc(ma.name)}</strong></td>
                              <td><span class="tag">${esc(ma.region)}</span></td>
                              <td class="num">${fmtUSD(ma.spend, 2)}</td>
                              <td class="num">${fmtInt(ma.clicks)}</td>
                              <td class="num">${fmtPct(ma.ctr, 2)}</td>
                              <td class="num">${fmtUSD(ma.cpc, 2)}</td>
                              <td class="num">${fmtUSD(ma.cpm, 2)}</td>
                            </tr>`
                          )
                          .join("")}
                        <tr style="background:var(--bg-subtle);font-weight:600;">
                          <td colspan="2">Meta 双户合计</td>
                          <td class="num">${fmtUSD(a.meta.total_spend, 2)}</td>
                          <td class="num">${fmtInt((a.meta.accounts || []).reduce((s, x) => s + x.clicks, 0))}</td>
                          <td class="num">—</td>
                          <td class="num">—</td>
                          <td class="num">—</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <div id="chartMetaSplit" class="chart-box-sm"></div>
                </div>`
          }
        </div>
      </div>

      <!-- 6. Google Waste Terms & Bing Ads -->
      <div class="grid-2">
        <div class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">Google Ads 零转化浪费搜索词（${esc(m.window_label)}）</h2>
              <div class="panel-sub">严格对应当前所选日期窗口，支持一键导出加否词</div>
            </div>
            <button class="btn btn-sm" id="btnCopyWasteTerms">复制全部否词</button>
          </div>
          <div class="panel-body">
            <div class="table-wrap" style="max-height:320px;overflow-y:auto;">
              <table class="data-table">
                <thead><tr><th>搜索词</th><th>系列</th><th class="num">浪费花费</th><th class="num">点击</th><th class="num">转化</th></tr></thead>
                <tbody>
                  ${(a.google.waste_terms || [])
                    .slice(0, 20)
                    .map(
                      (w) => `<tr>
                        <td><strong>${esc(w.search_term)}</strong></td>
                        <td class="cell-trunc" title="${esc(w.campaign_name)}">${esc(w.campaign_name)}</td>
                        <td class="num"><span class="tag bad">${fmtUSD(w.spend, 2)}</span></td>
                        <td class="num">${fmtInt(w.clicks)}</td>
                        <td class="num">${w.conversions}</td>
                      </tr>`
                    )
                    .join("") || `<tr><td colspan="5" class="empty-state">当前窗口暂无零转化浪费词</td></tr>`}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">Bing Ads 表现趋势与系列排行（${esc(m.window_label)}）</h2>
              <div class="panel-sub">总花费 ${fmtUSD(a.bing.totals.spend, 0)} · 平台转化额 ${fmtUSD(a.bing.totals.revenue, 0)} · ROAS ${fmtRoas(a.bing.totals.roas)} · CPC ${fmtUSD(a.bing.totals.cpc, 2)}</div>
            </div>
          </div>
          <div class="panel-body">
            <div id="chartBingDaily" class="chart-box-sm" style="height:155px;margin-bottom:10px;"></div>
            <div class="table-wrap" style="max-height:175px;overflow-y:auto;">
              <table class="data-table">
                <thead><tr><th>Bing 系列</th><th class="num">${esc(m.window_label)}花费</th><th class="num">转化额</th><th class="num">转化</th><th class="num">ROAS</th></tr></thead>
                <tbody>
                  ${(a.bing.campaigns || [])
                    .slice(0, 10)
                    .map((c) => {
                      const cls = c.spend >= 100 && c.roas < 2.0 ? "bad" : c.roas >= 4.0 ? "ok" : "";
                      return `<tr>
                        <td class="cell-trunc" title="${esc(c.name)}">${esc(c.name)}</td>
                        <td class="num">${fmtUSD(c.spend, 0)}</td>
                        <td class="num">${fmtUSD(c.revenue, 0)}</td>
                        <td class="num">${c.conversions}</td>
                        <td class="num"><span class="tag ${cls}">${fmtRoas(c.roas)}</span></td>
                      </tr>`;
                    })
                    .join("")}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    `;

    // Bind platform switch & category row selection
    $("prodPlatformSwitch")?.addEventListener("click", (e) => {
      const btn = e.target.closest(".window-btn");
      if (!btn) return;
      state.prodPlatform = btn.dataset.plat;
      state.prodCategory = null;
      renderAds();
    });
    document.querySelectorAll(".cat-select-row").forEach((tr) => {
      tr.addEventListener("click", () => {
        state.prodCategory = tr.dataset.cat;
        renderAds();
      });
    });

    $("btnCopyWasteTerms")?.addEventListener("click", () => {
      const list = (a.google.waste_terms || []).map((w) => w.search_term).filter(Boolean);
      window.__copyIssueList(list);
    });

    $("metaSubTabSwitch")?.addEventListener("click", (e) => {
      const btn = e.target.closest(".window-btn");
      if (!btn) return;
      state.metaSubTab = btn.dataset.sub;
      renderAds();
    });
    $("metaCreativeFilterSwitch")?.addEventListener("click", (e) => {
      const btn = e.target.closest(".window-btn");
      if (!btn) return;
      state.metaCreativeFilter = btn.dataset.cf;
      renderAds();
    });
    $("metaCampFilterSwitch")?.addEventListener("click", (e) => {
      const btn = e.target.closest(".window-btn");
      if (!btn) return;
      state.metaCampFilter = btn.dataset.mf;
      renderAds();
    });

    const pal = chartPalette();

    // Google TOF / MOF / BOF Allocation Chart
    mountChart("chartGoogleFunnel", {
      tooltip: { trigger: "axis" },
      legend: { data: ["花费占比 (%)", "转化价值占比 (%)", "ROAS (x)"], textStyle: { color: pal.text }, bottom: 0 },
      grid: { left: 46, right: 44, top: 28, bottom: 48 },
      xAxis: { type: "category", data: funnelAlloc.map((f) => f.stage), axisLabel: { color: pal.text, fontWeight: 600 } },
      yAxis: [
        { type: "value", name: "占比%", max: 100, axisLabel: { color: pal.text, formatter: "{value}%" }, splitLine: { lineStyle: { color: pal.grid } } },
        { type: "value", name: "ROAS", axisLabel: { color: pal.text, formatter: "{value}x" }, splitLine: { show: false } },
      ],
      series: [
        { name: "花费占比 (%)", type: "bar", data: funnelAlloc.map((f) => f.spend_share_pct), itemStyle: { color: pal.cobalt, borderRadius: [4, 4, 0, 0] }, barMaxWidth: 28 },
        { name: "转化价值占比 (%)", type: "bar", data: funnelAlloc.map((f) => f.revenue_share_pct), itemStyle: { color: pal.green, borderRadius: [4, 4, 0, 0] }, barMaxWidth: 28 },
        { name: "ROAS (x)", type: "line", yAxisIndex: 1, data: funnelAlloc.map((f) => f.roas), lineStyle: { color: pal.amber, width: 2.5 }, itemStyle: { color: pal.amber } },
      ],
    });

    mountChart("chartAdsReconcile", {
      tooltip: { trigger: "axis" },
      legend: { data: ["平台自报 ROAS", "Attribuly 第一方 ROAS"], textStyle: { color: pal.text }, bottom: 0 },
      grid: { left: 48, right: 20, top: 24, bottom: 52 },
      xAxis: { type: "category", data: rec.map((r) => r.label), axisLabel: { color: pal.text } },
      yAxis: { type: "value", axisLabel: { color: pal.text, formatter: "{value}x" }, splitLine: { lineStyle: { color: pal.grid } } },
      series: [
        { name: "平台自报 ROAS", type: "bar", data: rec.map((r) => r.platform_roas), itemStyle: { color: pal.slate, borderRadius: [4, 4, 0, 0] }, barMaxWidth: 34 },
        { name: "Attribuly 第一方 ROAS", type: "bar", data: rec.map((r) => r.attribuly_roas), itemStyle: { color: pal.cobalt, borderRadius: [4, 4, 0, 0] }, barMaxWidth: 34 },
      ],
    });

    if (msaFormats.length) {
      const shortFmtLabel = (s) => {
        if (s.includes("视频")) return "视频/UGC";
        if (s.includes("图片")) return "图片/静图";
        if (s.includes("目录")) return "目录/轮播";
        return "其他/邮编";
      };
      mountChart("chartMetaFormats", {
        tooltip: { trigger: "axis" },
        legend: { data: ["国内户花费", "美国户花费", "合计自报 ROAS"], textStyle: { color: pal.text }, bottom: 0 },
        grid: { left: 48, right: 46, top: 30, bottom: 52 },
        xAxis: {
          type: "category",
          data: msaFormats.map((f) => shortFmtLabel(f.format)),
          axisLabel: { color: pal.text, fontSize: 11.5 },
        },
        yAxis: [
          {
            type: "value",
            name: "花费 USD",
            axisLabel: { color: pal.text, formatter: (v) => (v >= 1000 ? (v / 1000).toFixed(0) + "k" : v) },
            splitLine: { lineStyle: { color: pal.grid } },
          },
          { type: "value", name: "ROAS", axisLabel: { color: pal.text, formatter: "{value}x" }, splitLine: { show: false } },
        ],
        series: [
          { name: "国内户花费", type: "bar", stack: "fmt", data: msaFormats.map((f) => f.cn_spend), itemStyle: { color: pal.cobalt }, barMaxWidth: 30 },
          { name: "美国户花费", type: "bar", stack: "fmt", data: msaFormats.map((f) => f.us_spend), itemStyle: { color: pal.teal, borderRadius: [4, 4, 0, 0] }, barMaxWidth: 30 },
          { name: "合计自报 ROAS", type: "line", yAxisIndex: 1, data: msaFormats.map((f) => f.total_roas), lineStyle: { color: pal.amber, width: 2.5 }, itemStyle: { color: pal.amber } },
        ],
      });
    }

    const ms = a.meta.daily_split || [];
    if ($("chartMetaSplit")) {
      mountChart("chartMetaSplit", {
        tooltip: { trigger: "axis" },
        legend: { data: ["国内户 (极捷孚)", "美国户 (Della)"], textStyle: { color: pal.text }, bottom: 0 },
        grid: { left: 50, right: 16, top: 18, bottom: 42 },
        xAxis: { type: "category", data: ms.map((r) => r.date.slice(5)), axisLabel: { color: pal.text } },
        yAxis: { type: "value", axisLabel: { color: pal.text }, splitLine: { lineStyle: { color: pal.grid } } },
        series: [
          { name: "国内户 (极捷孚)", type: "bar", stack: "meta", data: ms.map((r) => r.cn_spend), itemStyle: { color: pal.cobalt } },
          { name: "美国户 (Della)", type: "bar", stack: "meta", data: ms.map((r) => r.us_spend), itemStyle: { color: pal.teal } },
        ],
      });
    }

    const bd = a.bing.daily || [];
    mountChart("chartBingDaily", {
      tooltip: { trigger: "axis" },
      grid: { left: 48, right: 14, top: 12, bottom: 24 },
      xAxis: { type: "category", data: bd.map((r) => r.date.slice(5)), axisLabel: { color: pal.text, fontSize: 11 } },
      yAxis: { type: "value", axisLabel: { color: pal.text }, splitLine: { lineStyle: { color: pal.grid } } },
      series: [
        { name: "Bing 花费", type: "bar", data: bd.map((r) => r.spend), itemStyle: { color: pal.amber } },
        { name: "Bing 转化额", type: "line", smooth: 0.2, data: bd.map((r) => r.revenue), lineStyle: { color: pal.green, width: 2 }, itemStyle: { color: pal.green } },
      ],
    });
  }

  // ========================================================================
  // TAB 2.5: 投手操作复盘 (Google Official Audit + Meta Diff Engine + 3d Impact)
  // ========================================================================
  function renderOpsTab() {
    const ops = state.data.ops_audit || {};
    const sum = ops.summary || {};
    const operators = ops.operators || [];
    const gAll = ops.google_actions || [];
    const mAll = ops.meta_actions || [];
    const untouched = ops.untouched_bleeding_google || [];

    const verdictTag = (imp) => {
      const st = imp?.status || "no_data";
      const cls = st === "positive" ? "ok" : st === "negative" ? "bad" : st === "pending" ? "warn" : "";
      const prefix = st === "positive" ? "✅ " : st === "negative" ? "⚠️ " : st === "pending" ? "⏳ " : "";
      return `<span class="tag ${cls}">${prefix}${esc(imp?.verdict || "—")}</span>`;
    };

    const gTypes = ["all", "预算调整", "出价/tROAS", "否词管理", "新建广告/系列", "素材/文案", "启停状态", "关键词/定向", "PMax商品组"];
    const gFiltered = gAll.filter((a) => {
      if (state.opsOperatorFilter !== "all" && a.operator !== state.opsOperatorFilter) return false;
      if (state.opsTypeFilter !== "all" && a.action_type !== state.opsTypeFilter) return false;
      return true;
    });

    const mTypes = ["all", "新素材上线", "新建系列", "预算放缩", "系列停投"];
    const mFiltered = mAll.filter((a) => state.opsMetaFilter === "all" || a.action_type === state.opsMetaFilter);

    $("tab-ops").innerHTML = `
      <div class="notice-banner">
        <strong>口径透明说明：</strong>${esc(ops.meta_disclosure || "")}
        每日闭日同步后，关键变动与 3 日验收结果会<strong>自动写入高管经营简报（Markdown/离线 HTML）</strong>，并支持通过「设置与状态 → Webhook」自动推送到飞书 / 企微 / Slack。
      </div>

      <div class="kpi-grid kpi-grid-4">
        <div class="kpi-card">
          <div class="kpi-label"><span>Google 官方操作日志</span><span class="tag">${operators.length} 位投手</span></div>
          <div class="kpi-value">${fmtInt(sum.google_raw_events || 0)} 条</div>
          <div class="kpi-sub">归并后 ${fmtInt(sum.google_grouped_actions || 0)} 项系列级关键动作</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label"><span>Meta 侦测投放变动</span><span class="tag">国内+美国双户</span></div>
          <div class="kpi-value">${fmtInt(sum.meta_detected_actions || 0)} 项</div>
          <div class="kpi-sub">自动追踪新素材上线、新建系列、放缩与停投</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label"><span>改后 3 日效果验收</span>${sum.win_rate_pct !== null && sum.win_rate_pct !== undefined ? `<span class="tag ok">有效率 ${sum.win_rate_pct}%</span>` : ""}</div>
          <div class="kpi-value">✅ ${fmtInt(sum.positive_count || 0)} / ⚠️ ${fmtInt(sum.negative_count || 0)}</div>
          <div class="kpi-sub">基本持平 ${fmtInt(sum.neutral_count || 0)} 项 · 改前3日均 vs 改后3日均</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label"><span>观察中 / 无人盯盘</span>${untouched.length ? `<span class="tag warn">${untouched.length} 系列零优化</span>` : ""}</div>
          <div class="kpi-value">⏳ ${fmtInt(sum.pending_count || 0)} 项</div>
          <div class="kpi-sub">改后不足 2-3 天待自动验收（次日自动出结论）</div>
        </div>
      </div>

      <!-- Google 投手操作分布统计 -->
      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">Google Ads 投手操作统计与改后效果成绩单</h2>
            <div class="panel-sub">精确统计每位投手在预算、出价/tROAS、否词、新建广告、更新素材与启停上的操作分布及改后 3 日效果验收</div>
          </div>
        </div>
        <div class="panel-body">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Google 投手</th>
                  <th class="num">总操作条数</th>
                  <th class="num">预算调整</th>
                  <th class="num">出价/tROAS</th>
                  <th class="num">添加否词</th>
                  <th class="num">新建广告/系列</th>
                  <th class="num">更新素材/文案</th>
                  <th class="num">启停状态</th>
                  <th class="num">改后有效 / 走弱</th>
                </tr>
              </thead>
              <tbody>
                ${operators
                  .map(
                    (op) => `<tr>
                      <td><strong>${esc(op.operator)}</strong></td>
                      <td class="num"><strong>${fmtInt(op.total_events)}</strong></td>
                      <td class="num">${fmtInt(op.budget)}</td>
                      <td class="num">${fmtInt(op.bidding)}</td>
                      <td class="num">${fmtInt(op.negatives)}</td>
                      <td class="num">${fmtInt(op.creates)}</td>
                      <td class="num">${fmtInt(op.creatives)}</td>
                      <td class="num">${fmtInt(op.status)}</td>
                      <td class="num"><span class="tag ok">✅ ${op.positive_actions}</span> <span class="tag ${op.negative_actions ? "bad" : ""}">⚠️ ${op.negative_actions}</span></td>
                    </tr>`
                  )
                  .join("") || `<tr><td colspan="9" class="empty-state">暂无 Google 操作日志，请点击右上角「一键刷新」同步</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- Google Ads 投手操作明细与改后 3 日效果复盘 -->
      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">Google Ads 投手关键改动明细与改后 3 日效果复盘（官方 Change Events）</h2>
            <div class="panel-sub">同日同系列同类型细粒度操作自动聚合，展示「改前 3 日均 → 改后 3 日均」真实花费、转化额与 ROAS 反馈</div>
          </div>
          <select id="opsOperatorSelect" class="input" style="max-width:240px;padding:6px 10px;">
            <option value="all">全部投手 (${gAll.length} 项)</option>
            ${operators.map((op) => `<option value="${esc(op.operator)}" ${state.opsOperatorFilter === op.operator ? "selected" : ""}>${esc(op.operator)}</option>`).join("")}
          </select>
        </div>
        <div class="panel-body">
          <div class="pill-group" id="opsGoogleTypePills" style="margin-bottom:12px;">
            ${gTypes
              .map(
                (tp) =>
                  `<button class="filter-pill ${state.opsTypeFilter === tp ? "active" : ""}" data-tp="${esc(tp)}">${tp === "all" ? `全部动作 (${gAll.length})` : esc(tp)}</button>`
              )
              .join("")}
          </div>
          <div class="table-wrap" style="max-height:460px;overflow-y:auto;">
            <table class="data-table">
              <thead>
                <tr>
                  <th>日期 (PT)</th>
                  <th>投手</th>
                  <th>操作类型</th>
                  <th>广告系列</th>
                  <th>具体改动内容</th>
                  <th class="num">改前→改后日花</th>
                  <th class="num">改前→改后日转化</th>
                  <th class="num">改前→改后 ROAS</th>
                  <th>改后 3 日验收结论</th>
                </tr>
              </thead>
              <tbody>
                ${gFiltered
                  .slice(0, 60)
                  .map((a) => {
                    const imp = a.impact || {};
                    const hasCmp = imp.before_days > 0 || imp.after_days > 0;
                    return `<tr>
                      <td class="mono">${esc(a.date)}</td>
                      <td style="white-space:nowrap;">${esc(a.operator.split(" ")[0])}</td>
                      <td><span class="tag">${esc(a.action_type)}</span></td>
                      <td class="cell-trunc" style="max-width:210px;" title="${esc(a.campaign_name)}">${esc(a.campaign_name)}</td>
                      <td class="cell-trunc" style="max-width:260px;" title="${esc(a.detail_summary)}">${esc(a.detail_summary)}</td>
                      <td class="num">${hasCmp ? `${fmtUSD(imp.before_daily_spend, 0)} → ${fmtUSD(imp.after_daily_spend, 0)}` : "—"}</td>
                      <td class="num">${hasCmp ? `${fmtUSD(imp.before_daily_rev, 0)} → ${fmtUSD(imp.after_daily_rev, 0)}` : "—"}</td>
                      <td class="num">${hasCmp ? `<strong>${fmtRoas(imp.before_roas)} → ${fmtRoas(imp.after_roas)}</strong>` : "—"}</td>
                      <td>${verdictTag(imp)}</td>
                    </tr>`;
                  })
                  .join("") || `<tr><td colspan="9" class="empty-state">当前筛选条件下无操作记录</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- Meta (Facebook) 双户投放变动侦测与改后效果复盘 -->
      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">Meta (Facebook) 双户投放变动侦测与改后效果复盘</h2>
            <div class="panel-sub">自动追踪国内户（极捷孚）与美国户（Della）的新素材上线、新建系列、预算放缩（≥±55%）与系列停投，并复盘改后 3 日表现</div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <a class="btn btn-sm" href="${esc(state.data.ads?.meta?.structure_analysis?.ad_library_url || "https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=US&search_type=page&view_all_page_id=454731388043282")}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;">
              Meta Ad Library 看素材 ↗
            </a>
            <div class="pill-group" id="opsMetaTypePills">
              ${mTypes
                .map(
                  (tp) =>
                    `<button class="filter-pill ${state.opsMetaFilter === tp ? "active" : ""}" data-mtp="${esc(tp)}">${tp === "all" ? `全部 (${mAll.length})` : esc(tp)}</button>`
                )
                .join("")}
            </div>
          </div>
        </div>
        <div class="panel-body">
          <div class="table-wrap" style="max-height:420px;overflow-y:auto;">
            <table class="data-table">
              <thead>
                <tr>
                  <th>变动日期</th>
                  <th>Meta 账户</th>
                  <th>变动类型</th>
                  <th>所属系列</th>
                  <th>变动与素材明细</th>
                  <th class="num">改前→改后日花</th>
                  <th class="num">改前→改后 ROAS</th>
                  <th>改后效果结论</th>
                </tr>
              </thead>
              <tbody>
                ${mFiltered
                  .slice(0, 50)
                  .map((a) => {
                    const imp = a.impact || {};
                    const isNew = a.action_type === "新素材上线" || a.action_type === "新建系列";
                    return `<tr>
                      <td class="mono">${esc(a.date)}</td>
                      <td><span class="tag">${esc(a.account_region)}</span></td>
                      <td><span class="tag">${esc(a.action_type)}</span></td>
                      <td class="cell-trunc" style="max-width:210px;" title="${esc(a.campaign_name)}">${esc(a.campaign_name)}</td>
                      <td class="cell-trunc" style="max-width:290px;" title="${esc(a.detail_summary)}">${esc(a.detail_summary)}</td>
                      <td class="num">${isNew ? `上线累计 ${fmtUSD(imp.after_total_spend, 0)}` : `${fmtUSD(imp.before_daily_spend, 0)} → ${fmtUSD(imp.after_daily_spend, 0)}`}</td>
                      <td class="num"><strong>${isNew ? fmtRoas(imp.after_roas) : `${fmtRoas(imp.before_roas)} → ${fmtRoas(imp.after_roas)}`}</strong></td>
                      <td>${verdictTag(imp)}</td>
                    </tr>`;
                  })
                  .join("") || `<tr><td colspan="8" class="empty-state">当前筛选条件下暂无 Meta 侦测变动</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      ${
        untouched.length
          ? `<div class="panel">
              <div class="panel-header">
                <div>
                  <h2 class="panel-title">⚠️ 重点关注：高花费低 ROAS 但近 14 天零优化的 Google 系列</h2>
                  <div class="panel-sub">消耗 ≥ $1,500 且 ROAS < 2.5x，但过去 14 天操作日志中没有任何调整记录，建议立即提醒投手排查</div>
                </div>
              </div>
              <div class="panel-body">
                <div class="table-wrap">
                  <table class="data-table">
                    <thead><tr><th>系列名称</th><th>类型</th><th class="num">窗口花费</th><th class="num">转化价值</th><th class="num">ROAS</th></tr></thead>
                    <tbody>
                      ${untouched
                        .map(
                          (u) => `<tr>
                            <td><strong>${esc(u.campaign_name)}</strong></td>
                            <td><span class="tag">${esc(u.channel_type)}</span></td>
                            <td class="num">${fmtUSD(u.spend, 0)}</td>
                            <td class="num">${fmtUSD(u.revenue, 0)}</td>
                            <td class="num"><span class="tag bad">${fmtRoas(u.roas)}</span></td>
                          </tr>`
                        )
                        .join("")}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>`
          : ""
      }
    `;

    $("opsOperatorSelect")?.addEventListener("change", (e) => {
      state.opsOperatorFilter = e.target.value;
      renderOpsTab();
    });
    $("opsGoogleTypePills")?.addEventListener("click", (e) => {
      const btn = e.target.closest(".filter-pill");
      if (!btn) return;
      state.opsTypeFilter = btn.dataset.tp;
      renderOpsTab();
    });
    $("opsMetaTypePills")?.addEventListener("click", (e) => {
      const btn = e.target.closest(".filter-pill");
      if (!btn) return;
      state.opsMetaFilter = btn.dataset.mtp;
      renderOpsTab();
    });
  }

  // ========================================================================
  // TAB 3: 流量与页面 (Window-Linked Funnel w/ PoP+YoY + Top 20 Pages & Value)
  // ========================================================================
  function renderTraffic() {
    const m = state.data.meta;
    const t = state.data.traffic;
    const p = state.data.pages;
    const f = t.funnel || {};

    $("tab-traffic").innerHTML = `
      <!-- 四段转化漏斗（随时间窗口联动 + 环比 PoP & 同比 YoY） -->
      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">独立站四段转化漏斗 — ${esc(f.period_label)}（含环比 & 同比）</h2>
            <div class="panel-sub">${esc(f.pop_label || "")} · ${esc(f.yoy_label || "")}（随顶部时间窗口自动联动）</div>
          </div>
        </div>
        <div class="panel-body">
          <div class="funnel-steps">
            <div class="funnel-step">
              <div class="funnel-step-name">1. 进站会话 (Sessions)</div>
              <div class="funnel-step-val">${fmtInt(f.sessions)}</div>
              <div class="funnel-step-rate" style="display:flex;gap:5px;flex-wrap:wrap;margin-top:6px;">
                ${deltaBadge(f.sessions_pop_pct, false, "环")}
                ${deltaBadge(f.sessions_yoy_pct, false, "同")}
              </div>
              <div class="funnel-step-rate">基准 100%</div>
            </div>
            <div class="funnel-step">
              <div class="funnel-step-name">2. 加入购物车 (ATC)</div>
              <div class="funnel-step-val">${fmtInt(f.atc)}</div>
              <div class="funnel-step-rate" style="display:flex;gap:5px;flex-wrap:wrap;margin-top:6px;">
                ${deltaBadge(f.atc_pop_pct, false, "环")}
                ${deltaBadge(f.atc_yoy_pct, false, "同")}
              </div>
              <div class="funnel-step-rate">加购率 <strong>${fmtPct(f.atc_rate_pct, 2)}</strong> · ${ppBadge(f.atc_rate_pop_pp, "环")} ${ppBadge(f.atc_rate_yoy_pp, "同")}</div>
            </div>
            <div class="funnel-step">
              <div class="funnel-step-name">3. 进入结账 (Checkout)</div>
              <div class="funnel-step-val">${fmtInt(f.checkout)}</div>
              <div class="funnel-step-rate" style="display:flex;gap:5px;flex-wrap:wrap;margin-top:6px;">
                ${deltaBadge(f.checkout_pop_pct, false, "环")}
                ${deltaBadge(f.checkout_yoy_pct, false, "同")}
              </div>
              <div class="funnel-step-rate">加购→结账 <strong>${fmtPct(f.atc_to_checkout_pct, 1)}</strong> · ${ppBadge(f.atc_to_checkout_pop_pp, "环")} ${ppBadge(f.atc_to_checkout_yoy_pp, "同")}</div>
            </div>
            <div class="funnel-step">
              <div class="funnel-step-name">4. 完成支付 (Purchase)</div>
              <div class="funnel-step-val">${fmtInt(f.orders)}</div>
              <div class="funnel-step-rate" style="display:flex;gap:5px;flex-wrap:wrap;margin-top:6px;">
                ${deltaBadge(f.orders_pop_pct, false, "环")}
                ${deltaBadge(f.orders_yoy_pct, false, "同")}
              </div>
              <div class="funnel-step-rate">全站 CVR <strong>${fmtPct(f.conversion_rate_pct, 2)}</strong> · ${ppBadge(f.cvr_pop_pp, "环")} ${ppBadge(f.cvr_yoy_pp, "同")}</div>
            </div>
          </div>
          <div id="chartTrafficDaily" class="chart-box-sm"></div>
        </div>
      </div>

      <!-- 网站流量 Top 20 页面 + 实际转化价值 -->
      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">网站流量前 20 页面与实际转化价值（${esc(m.window_label)}）</h2>
            <div class="panel-sub">融合 Shopify 页面流量（${esc(p.shopify_landings_period)}）、GA4 商品页加购、Attribuly 实付转化价值与关联 Google 广告表现</div>
          </div>
        </div>
        <div class="panel-body">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>页面路径</th>
                  <th class="num">Shopify 会话</th>
                  <th class="num">GA4 加购</th>
                  <th class="num">归因订单</th>
                  <th class="num">实际转化价值</th>
                  <th class="num">单次会话价值</th>
                  <th class="num">关联 Google 花费</th>
                  <th class="num">Google ROAS</th>
                </tr>
              </thead>
              <tbody>
                ${(p.top_20_pages || [])
                  .map((pg, idx) => {
                    const rCls = pg.google_spend >= 200 && pg.google_roas !== null && pg.google_roas < 2.0 ? "bad" : pg.google_roas >= 4.0 ? "ok" : "";
                    return `<tr>
                      <td>${idx + 1}</td>
                      <td class="cell-trunc mono" style="max-width:340px;" title="${esc(pg.path)}">${esc(pg.path)}</td>
                      <td class="num"><strong>${pg.sessions ? fmtInt(pg.sessions) : (pg.ad_clicks ? fmtInt(pg.ad_clicks) + "*" : "—")}</strong></td>
                      <td class="num">${pg.ga4_atc ? fmtInt(pg.ga4_atc) : "—"}</td>
                      <td class="num">${pg.orders ? fmtInt(pg.orders) : "0"}</td>
                      <td class="num"><strong>${fmtUSD(pg.conversion_value, 0)}</strong></td>
                      <td class="num">${pg.rev_per_session !== null ? fmtUSD(pg.rev_per_session, 2) : "—"}</td>
                      <td class="num">${pg.google_spend ? fmtUSD(pg.google_spend, 0) : "—"}</td>
                      <td class="num">${pg.google_roas !== null ? `<span class="tag ${rCls}">${fmtRoas(pg.google_roas)}</span>` : "—"}</td>
                    </tr>`;
                  })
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
              <h2 class="panel-title">GA4 流量来源 / 媒介 Top 15（${esc(m.window_label)}）</h2>
              <div class="panel-sub">整站访客构成与获客结构</div>
            </div>
          </div>
          <div class="panel-body">
            <div class="table-wrap" style="max-height:310px;overflow-y:auto;">
              <table class="data-table">
                <thead><tr><th>Source / Medium</th><th class="num">GA4 会话数</th></tr></thead>
                <tbody>
                  ${(t.ga4_sources || [])
                    .map((s) => `<tr><td class="mono">${esc(s.source_medium)}</td><td class="num">${fmtInt(s.sessions)}</td></tr>`)
                    .join("")}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">访问设备结构（${esc(t.device_period || "近期")}）与月度转化率趋势</h2>
              <div class="panel-sub">对比移动端/桌面端占比与全站 CVR 变化</div>
            </div>
          </div>
          <div class="panel-body">
            <div style="display:flex;gap:10px;margin-bottom:10px;flex-wrap:wrap;">
              ${(t.devices || [])
                .map((dv) => `<span class="tag">${esc(dv.device)}: <strong>${fmtPct(dv.share_pct, 1)}</strong> (${fmtInt(dv.sessions)})</span>`)
                .join("")}
            </div>
            <div id="chartFunnelHistory" class="chart-box-sm"></div>
          </div>
        </div>
      </div>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">站内搜索分析：热门词 vs 无结果缺口（${esc(m.window_label)}）</h2>
              <div class="panel-sub">累计无结果搜索 ${fmtInt(p.no_result_total)} 次 — 直接反映站内搜索与配件缺口</div>
            </div>
          </div>
          <div class="panel-body">
            <div class="grid-2" style="gap:12px;margin-bottom:0;">
              <div class="table-wrap" style="max-height:280px;overflow-y:auto;">
                <table class="data-table">
                  <thead><tr><th>无结果词（搜空）</th><th class="num">次数</th></tr></thead>
                  <tbody>
                    ${(p.no_result_searches || [])
                      .slice(0, 15)
                      .map((x) => `<tr><td><span class="tag bad">${esc(x.query)}</span></td><td class="num">${fmtInt(x.searches)}</td></tr>`)
                      .join("") || `<tr><td colspan="2" class="empty-state">无搜空词</td></tr>`}
                  </tbody>
                </table>
              </div>
              <div class="table-wrap" style="max-height:280px;overflow-y:auto;">
                <table class="data-table">
                  <thead><tr><th>热门站内词</th><th class="num">搜索</th><th class="num">点击率</th></tr></thead>
                  <tbody>
                    ${(p.top_searches || [])
                      .slice(0, 15)
                      .map((x) => `<tr><td>${esc(x.query)}</td><td class="num">${fmtInt(x.searches)}</td><td class="num">${fmtPct(x.click_rate_pct, 1)}</td></tr>`)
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
              <h2 class="panel-title">官网改版与页面变更时间轴</h2>
              <div class="panel-sub">用于排查流量与转化骤变诱因</div>
            </div>
          </div>
          <div class="panel-body">
            <div class="table-wrap" style="max-height:280px;overflow-y:auto;">
              <table class="data-table">
                <thead><tr><th>日期</th><th>类型</th><th>变更说明</th></tr></thead>
                <tbody>
                  ${(p.website_changes || [])
                    .slice(0, 15)
                    .map(
                      (c) => `<tr>
                        <td class="mono">${esc(c.date)}</td>
                        <td><span class="tag">${esc(c.kind)}</span></td>
                        <td class="cell-trunc" title="${esc(c.message)}">${esc(c.message)}</td>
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

    const pal = chartPalette();
    const td = t.daily_traffic || [];
    mountChart("chartTrafficDaily", {
      tooltip: { trigger: "axis" },
      legend: { data: ["付费会话", "非付费会话", "非付费占比 (%)", "GA4 商品页加购"], textStyle: { color: pal.text }, bottom: 0 },
      grid: { left: 52, right: 50, top: 28, bottom: 44 },
      xAxis: { type: "category", data: td.map((r) => r.date.slice(5)), axisLabel: { color: pal.text } },
      yAxis: [
        { type: "value", axisLabel: { color: pal.text }, splitLine: { lineStyle: { color: pal.grid } } },
        { type: "value", max: 100, axisLabel: { color: pal.text, formatter: "{value}%" }, splitLine: { show: false } },
      ],
      series: [
        { name: "付费会话", type: "bar", stack: "sess", data: td.map((r) => r.paid_sessions), itemStyle: { color: pal.cobalt, opacity: 0.78 } },
        { name: "非付费会话", type: "bar", stack: "sess", data: td.map((r) => r.non_paid_sessions), itemStyle: { color: pal.green, opacity: 0.85 } },
        { name: "GA4 商品页加购", type: "line", data: td.map((r) => r.pdp_atc), lineStyle: { color: pal.amber, width: 2 }, itemStyle: { color: pal.amber } },
        { name: "非付费占比 (%)", type: "line", yAxisIndex: 1, smooth: 0.25, data: td.map((r) => r.non_paid_share_pct), lineStyle: { color: pal.teal, width: 2, type: "dashed" }, itemStyle: { color: pal.teal } },
      ],
    });

    const fh = f.monthly_history || [];
    mountChart("chartFunnelHistory", {
      tooltip: { trigger: "axis" },
      legend: { data: ["加购率 (%)", "支付转化率 CVR (%)"], textStyle: { color: pal.text }, bottom: 0 },
      grid: { left: 46, right: 16, top: 24, bottom: 40 },
      xAxis: { type: "category", data: fh.map((r) => r.month), axisLabel: { color: pal.text } },
      yAxis: { type: "value", axisLabel: { color: pal.text, formatter: "{value}%" }, splitLine: { lineStyle: { color: pal.grid } } },
      series: [
        { name: "加购率 (%)", type: "line", smooth: 0.25, data: fh.map((r) => r.atc_rate_pct), lineStyle: { color: pal.cobalt, width: 2 }, itemStyle: { color: pal.cobalt } },
        { name: "支付转化率 CVR (%)", type: "line", smooth: 0.25, data: fh.map((r) => r.cvr_pct), lineStyle: { color: pal.green, width: 2.5 }, itemStyle: { color: pal.green } },
      ],
    });
  }

  // ========================================================================
  // TAB 4: SEO 自然搜索 (Full PoP Deltas + Window-Aligned Queries)
  // ========================================================================
  function renderSeo() {
    const m = state.data.meta;
    const s = state.data.seo;
    const sum = s.summary || {};

    $("tab-seo").innerHTML = `
      <div class="notice-banner">
        Google Search Console 自然搜索存在官方约 2 天封存延迟，当前 <strong>${esc(m.window_label)}</strong> 区间：<strong>${esc(s.date_start)} ~ ${esc(s.date_end)} PT</strong>（环比上期：${esc(s.prev_date_start)} ~ ${esc(s.prev_date_end)}）。
      </div>

      <div class="kpi-grid kpi-grid-4">
        <div class="kpi-card">
          <div class="kpi-label"><span>自然搜索点击 (Clicks)</span>${deltaBadge(sum.clicks_delta_pct, false, "环比")}</div>
          <div class="kpi-value">${fmtInt(sum.clicks)}</div>
          <div class="kpi-sub">上期 ${fmtInt(sum.prev_clicks)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label"><span>自然搜索曝光 (Impressions)</span>${deltaBadge(sum.impressions_delta_pct, false, "环比")}</div>
          <div class="kpi-value">${fmtInt(sum.impressions)}</div>
          <div class="kpi-sub">上期 ${fmtInt(sum.prev_impressions)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label"><span>平均点击率 (CTR)</span>${ppBadge(sum.ctr_delta_pp, "环比")}</div>
          <div class="kpi-value">${fmtPct(sum.ctr_pct, 2)}</div>
          <div class="kpi-sub">上期 ${sum.prev_ctr_pct !== null ? fmtPct(sum.prev_ctr_pct, 2) : "—"} · 变动 ${sum.ctr_delta_pct !== null ? (sum.ctr_delta_pct > 0 ? "+" : "") + sum.ctr_delta_pct + "%" : "—"}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label"><span>品牌词 vs 非品牌词占比</span><span class="tag">品牌 ${fmtPct(sum.brand_share_pct, 1)}</span></div>
          <div class="kpi-value">${fmtInt(sum.brand_clicks)} / ${fmtInt(sum.non_brand_clicks)}</div>
          <div class="kpi-sub" style="flex-wrap:wrap;gap:4px;">
            <span>品牌 ${deltaBadge(sum.brand_clicks_delta_pct)}</span>
            <span>非品牌 ${deltaBadge(sum.non_brand_clicks_delta_pct)}</span>
          </div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">GSC 自然搜索每日点击与曝光趋势（${esc(m.window_label)}）</h2>
          </div>
        </div>
        <div class="panel-body"><div id="chartSeoDaily" class="chart-box-sm"></div></div>
      </div>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">排名下滑 / 点击流失关键词（${esc(m.window_label)} 环比）</h2>
              <div class="panel-sub">优先排查排名掉位和核心流量流失的自然词</div>
            </div>
          </div>
          <div class="panel-body">
            <div class="table-wrap" style="max-height:330px;overflow-y:auto;">
              <table class="data-table">
                <thead><tr><th>搜索词</th><th>类型</th><th class="num">本期点击</th><th class="num">环比变化</th><th class="num">均排</th><th class="num">排名变化</th></tr></thead>
                <tbody>
                  ${(s.declining_queries || []).length
                    ? s.declining_queries
                        .map(
                          (q) => `<tr>
                            <td><strong>${esc(q.query)}</strong></td>
                            <td><span class="tag">${q.is_brand ? "品牌" : "非品牌"}</span></td>
                            <td class="num">${fmtInt(q.clicks)}</td>
                            <td class="num"><span class="tag bad">${q.clicks_delta > 0 ? "+" : ""}${q.clicks_delta}</span></td>
                            <td class="num">${q.position}</td>
                            <td class="num">${q.position_delta > 0 ? "+" : ""}${q.position_delta}</td>
                          </tr>`
                        )
                        .join("")
                    : `<tr><td colspan="6" class="empty-state">当前窗口暂无显著排名下滑关键词</td></tr>`}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">高曝光低 CTR 提效机会词（${esc(m.window_label)}）</h2>
              <div class="panel-sub">优化 TDK 标题与商品 Schema 富摘要可直接放大自然点击</div>
            </div>
          </div>
          <div class="panel-body">
            <div class="table-wrap" style="max-height:330px;overflow-y:auto;">
              <table class="data-table">
                <thead><tr><th>搜索词</th><th class="num">曝光</th><th class="num">点击</th><th class="num">CTR</th><th class="num">平均排名</th></tr></thead>
                <tbody>
                  ${(s.opportunity_queries || [])
                    .slice(0, 20)
                    .map((q) => {
                      const lowCtr = q.impressions >= 500 && q.ctr_pct <= 1.5;
                      return `<tr>
                        <td><strong>${esc(q.query)}</strong></td>
                        <td class="num">${fmtInt(q.impressions)}</td>
                        <td class="num">${fmtInt(q.clicks)}</td>
                        <td class="num"><span class="tag ${lowCtr ? "warn" : ""}">${fmtPct(q.ctr_pct, 2)}</span></td>
                        <td class="num">${q.position}</td>
                      </tr>`;
                    })
                    .join("")}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-header"><h2 class="panel-title">Top SEO 自然搜索词与环比（${esc(m.window_label)}）</h2></div>
          <div class="panel-body">
            <div class="table-wrap" style="max-height:300px;overflow-y:auto;">
              <table class="data-table">
                <thead><tr><th>搜索词</th><th>类型</th><th class="num">本期点击</th><th class="num">上期点击</th><th class="num">点击环比</th><th class="num">均排</th></tr></thead>
                <tbody>
                  ${(s.top_queries || [])
                    .slice(0, 25)
                    .map(
                      (q) => `<tr>
                        <td>${esc(q.query)}</td>
                        <td><span class="tag">${q.is_brand ? "品牌" : "非品牌"}</span></td>
                        <td class="num"><strong>${fmtInt(q.clicks)}</strong></td>
                        <td class="num">${q.prev_clicks !== null ? fmtInt(q.prev_clicks) : "—"}</td>
                        <td class="num">${deltaBadge(q.clicks_delta_pct)}</td>
                        <td class="num">${q.position}</td>
                      </tr>`
                    )
                    .join("")}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header"><h2 class="panel-title">Top SEO 自然流量承接页面（近2月）</h2></div>
          <div class="panel-body">
            <div class="table-wrap" style="max-height:300px;overflow-y:auto;">
              <table class="data-table">
                <thead><tr><th>页面路径</th><th class="num">点击</th><th class="num">曝光</th><th class="num">CTR</th><th class="num">均排</th></tr></thead>
                <tbody>
                  ${(s.top_pages || [])
                    .map(
                      (pg) => `<tr>
                        <td class="cell-trunc mono" title="${esc(pg.page_url)}">${esc(pg.path)}</td>
                        <td class="num"><strong>${fmtInt(pg.clicks)}</strong></td>
                        <td class="num">${fmtInt(pg.impressions)}</td>
                        <td class="num">${fmtPct(pg.ctr_pct, 2)}</td>
                        <td class="num">${pg.position}</td>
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

    const pal = chartPalette();
    const gd = s.daily || [];
    mountChart("chartSeoDaily", {
      tooltip: { trigger: "axis" },
      legend: { data: ["自然点击 (Clicks)", "自然曝光 (Impressions)"], textStyle: { color: pal.text }, bottom: 0 },
      grid: { left: 52, right: 56, top: 34, bottom: 46 },
      xAxis: { type: "category", data: gd.map((r) => r.date.slice(5)), axisLabel: { color: pal.text } },
      yAxis: [
        { type: "value", name: "点击", axisLabel: { color: pal.text }, splitLine: { lineStyle: { color: pal.grid } } },
        { type: "value", name: "曝光", axisLabel: { color: pal.text, formatter: (v) => (v / 1000).toFixed(0) + "k" }, splitLine: { show: false } },
      ],
      series: [
        { name: "自然点击 (Clicks)", type: "line", smooth: 0.25, data: gd.map((r) => r.clicks), lineStyle: { color: pal.green, width: 2.5 }, itemStyle: { color: pal.green }, areaStyle: { color: pal.green, opacity: 0.08 } },
        { name: "自然曝光 (Impressions)", type: "bar", yAxisIndex: 1, data: gd.map((r) => r.impressions), itemStyle: { color: pal.cobalt, opacity: 0.28 }, barMaxWidth: 18 },
      ],
    });
  }

  // ========================================================================
  // TAB 5: 商品 · 渠道 · 地域 (SKUs, CRM/Affiliate, US 50 States)
  // ========================================================================
  function renderExtended() {
    const m = state.data.meta;
    const ext = state.data.extended;
    const p = state.data.pages;
    const gProds = state.data.ads.google.products || [];
    const crm = ext.crm_affiliate || {};
    const states = ext.us_states || [];

    $("tab-extended").innerHTML = `
      <div class="grid-2">
        <div class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">独立站热销 SKU 排行（Shopify 原生净销量 · ${esc(m.window_label)}）</h2>
              <div class="panel-sub">精确原生 SKU 净件数与净销售额</div>
            </div>
          </div>
          <div class="panel-body">
            <div class="table-wrap" style="max-height:330px;overflow-y:auto;">
              <table class="data-table">
                <thead><tr><th>#</th><th>SKU</th><th class="num">净销量 (件)</th><th class="num">净销售额</th></tr></thead>
                <tbody>
                  ${(ext.top_skus || [])
                    .map(
                      (s) => `<tr>
                        <td>${s.rank || ""}</td>
                        <td class="mono"><strong>${esc(s.sku)}</strong></td>
                        <td class="num">${fmtInt(s.units)}</td>
                        <td class="num"><strong>${fmtUSD(s.net_sales, 0)}</strong></td>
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
              <h2 class="panel-title">GA4 商品页（/products/）加购热度 Top 20（${esc(m.window_label)}）</h2>
              <div class="panel-sub">商品页加购事件数（联动热销 SKU 与投放选品）</div>
            </div>
          </div>
          <div class="panel-body">
            <div class="table-wrap" style="max-height:330px;overflow-y:auto;">
              <table class="data-table">
                <thead><tr><th>商品页路径</th><th class="num">加购事件数</th></tr></thead>
                <tbody>
                  ${(p.ga4_pdp_atc || [])
                    .map((r) => `<tr><td class="cell-trunc mono" title="${esc(r.page_path)}">${esc(r.page_path)}</td><td class="num"><strong>${fmtInt(r.atc_events)}</strong></td></tr>`)
                    .join("")}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">联盟营销与邮件 CRM 渠道汇总（${esc(m.window_label)}）</h2>
              <div class="panel-sub">Impact / GoAffPro / PartnerBoost 三联盟 + Klaviyo / Shopify Email</div>
            </div>
          </div>
          <div class="panel-body">
            <div class="table-wrap" style="margin-bottom:12px;">
              <table class="data-table">
                <thead><tr><th>联盟平台</th><th class="num">订单 / 转化</th><th class="num">销售额</th><th class="num">佣金支出</th><th>说明</th></tr></thead>
                <tbody>
                  ${(crm.affiliates || [])
                    .map(
                      (af) => `<tr>
                        <td><strong>${esc(af.platform)}</strong></td>
                        <td class="num">${fmtInt(af.orders)}</td>
                        <td class="num">${fmtUSD(af.sales, 0)}</td>
                        <td class="num">${fmtUSD(af.commission, 2)}</td>
                        <td class="panel-sub">${esc(af.note)}</td>
                      </tr>`
                    )
                    .join("")}
                </tbody>
              </table>
            </div>
            <div class="notice-banner" style="margin-bottom:0;">
              <strong>Klaviyo 邮件归因</strong>：${
                crm.klaviyo?.available
                  ? `已同步区间 ${esc(crm.klaviyo.date_range)}（详情见归因渠道汇总 Email 行）`
                  : "当前窗口暂未覆盖"
              } · <strong>Shopify Email</strong>：${crm.shopify_email?.available ? "已接入历史邮件归因数据" : "待同步"}
            </div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <div>
              <h2 class="panel-title">Google Shopping 核心投放商品表现（${esc(m.window_label)}）</h2>
              <div class="panel-sub">按花费排序，对照商品级 ROAS（按品类钻取请见「广告与归因」页）</div>
            </div>
          </div>
          <div class="panel-body">
            <div class="table-wrap" style="max-height:270px;overflow-y:auto;">
              <table class="data-table">
                <thead><tr><th>商品 ID / 标题</th><th class="num">花费</th><th class="num">转化额</th><th class="num">ROAS</th></tr></thead>
                <tbody>
                  ${gProds
                    .slice(0, 15)
                    .map((pr) => {
                      const cls = pr.spend >= 300 && pr.roas < 2.0 ? "bad" : pr.roas >= 4.0 ? "ok" : "";
                      return `<tr>
                        <td class="cell-trunc" title="${esc(pr.title)}"><strong>${esc(pr.item_id)}</strong> ${esc(pr.title)}</td>
                        <td class="num">${fmtUSD(pr.spend, 0)}</td>
                        <td class="num">${fmtUSD(pr.revenue, 0)}</td>
                        <td class="num"><span class="tag ${cls}">${fmtRoas(pr.roas)}</span></td>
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
            <h2 class="panel-title">美国 50 州地域分布（基准月：${esc(ext.geo_month || "近期")}）</h2>
            <div class="panel-sub">HVAC / 热泵强气候属性：按州对比独立站销售额、访客会话与 Google/Meta 地域广告花费</div>
          </div>
          <input id="geoSearchInput" class="input" style="max-width:210px;padding:6px 10px;" placeholder="搜索州名或简称 (如 CA, TX)" value="${esc(state.geoSearch)}" />
        </div>
        <div class="panel-body">
          <div class="grid-2" style="margin-bottom:0;">
            <div id="chartUsStates" class="chart-box-tall"></div>
            <div class="table-wrap" style="max-height:380px;overflow-y:auto;">
              <table class="data-table">
                <thead><tr><th>州</th><th class="num">独立站净销</th><th class="num">订单</th><th class="num">会话</th><th class="num">CVR</th><th class="num">地域广告花费</th></tr></thead>
                <tbody id="geoTableBody"></tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    `;

    function fillGeoTable(filter) {
      const q = (filter || "").trim().toLowerCase();
      const rows = states.filter(
        (st) => !q || st.state_code.toLowerCase().includes(q) || st.state_name.toLowerCase().includes(q)
      );
      $("geoTableBody").innerHTML = rows
        .map(
          (st) => `<tr>
            <td><strong>${esc(st.state_code)}</strong> <span class="panel-sub">${esc(st.state_name)}</span></td>
            <td class="num">${fmtUSD(st.net_sales, 0)}</td>
            <td class="num">${fmtInt(st.orders)}</td>
            <td class="num">${fmtInt(st.sessions)}</td>
            <td class="num">${fmtPct(st.cvr_pct, 2)}</td>
            <td class="num">${fmtUSD(st.ad_spend, 0)}</td>
          </tr>`
        )
        .join("");
    }
    fillGeoTable(state.geoSearch);
    $("geoSearchInput")?.addEventListener("input", (e) => {
      state.geoSearch = e.target.value;
      fillGeoTable(state.geoSearch);
    });

    const pal = chartPalette();
    const top15 = states.slice(0, 15).reverse();
    mountChart("chartUsStates", {
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
      legend: { data: ["独立站销售额 ($)", "地域广告花费 ($)"], textStyle: { color: pal.text }, bottom: 0 },
      grid: { left: 48, right: 20, top: 14, bottom: 44 },
      xAxis: { type: "value", axisLabel: { color: pal.text, formatter: (v) => (v >= 1000 ? (v / 1000).toFixed(0) + "k" : v) }, splitLine: { lineStyle: { color: pal.grid } } },
      yAxis: { type: "category", data: top15.map((s) => s.state_code), axisLabel: { color: pal.text, fontWeight: 600 } },
      series: [
        { name: "独立站销售额 ($)", type: "bar", data: top15.map((s) => s.net_sales), itemStyle: { color: pal.cobalt, borderRadius: [0, 4, 4, 0] } },
        { name: "地域广告花费 ($)", type: "bar", data: top15.map((s) => s.ad_spend), itemStyle: { color: pal.amber, borderRadius: [0, 4, 4, 0] } },
      ],
    });
  }

  // ========================================================================
  // TAB 6: 问题诊断中心 (Strictly Window-Aligned Diagnostics Center)
  // ========================================================================
  function renderDiagnosticsTab() {
    const m = state.data.meta;
    const diag = state.data.diagnostics || {};
    const allIssues = diag.issues || [];
    const cats = [
      { id: "all", label: `全部 (${allIssues.length})` },
      { id: "ads_waste", label: `广告浪费与低效 (${allIssues.filter((i) => i.category === "ads_waste").length})` },
      { id: "anomaly_audit", label: `经营与流量异动 (${allIssues.filter((i) => i.category === "anomaly_audit").length})` },
      { id: "seo_health", label: `SEO 流量诊断 (${allIssues.filter((i) => i.category === "seo_health").length})` },
      { id: "page_funnel", label: `页面与转化流失 (${allIssues.filter((i) => i.category === "page_funnel").length})` },
    ];
    const filtered = state.diagFilter === "all" ? allIssues : allIssues.filter((i) => i.category === state.diagFilter);

    $("tab-diagnostics").innerHTML = `
      <div class="panel">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">DELLA 独立站自动问题诊断中心 — ${esc(m.window_label)}（${esc(m.date_start)} ~ ${esc(m.date_end)}）</h2>
            <div class="panel-sub">共检出 🔴 高危 ${diag.critical_count || 0} 项 · 🟡 关注 ${diag.warning_count || 0} 项 · 随所选时间窗口严格联动重算</div>
          </div>
          <button class="btn btn-sm" id="btnDiagOpenThresh">调整诊断阈值</button>
        </div>
        <div class="panel-body">
          <div class="diag-summary-bar">
            <div class="pill-group" id="diagFilterGroup">
              ${cats
                .map(
                  (c) =>
                    `<button class="filter-pill ${state.diagFilter === c.id ? "active" : ""}" data-cat="${c.id}">${esc(c.label)}</button>`
                )
                .join("")}
            </div>
          </div>
          ${renderIssueCards(filtered, "diag")}
        </div>
      </div>
    `;

    $("btnDiagOpenThresh")?.addEventListener("click", openSettingsDrawer);
    $("diagFilterGroup")?.addEventListener("click", (e) => {
      const btn = e.target.closest(".filter-pill");
      if (!btn) return;
      state.diagFilter = btn.dataset.cat;
      renderDiagnosticsTab();
    });
  }

  // ---------- Settings & Source Health Drawer ----------
  const THRESHOLD_LABELS = [
    ["min_roas_google", "Google 最低 ROAS 警戒线"],
    ["min_roas_meta", "Meta 最低 ROAS 警戒线"],
    ["min_roas_bing", "Bing 最低 ROAS 警戒线"],
    ["min_campaign_spend_for_roas_alert", "低 ROAS 排查最小花费 ($)"],
    ["zero_conv_term_min_spend", "零转化搜索词花费阈值 ($)"],
    ["attribution_gap_ratio", "自报/归因虚高倍数阈值"],
    ["meta_account_roas_gap_pct", "Meta 双户 CPC 差异阈值 (%)"],
    ["pop_drop_warning_pct", "环比下滑关注阈值 (%)"],
    ["pop_drop_critical_pct", "环比下滑高危阈值 (%)"],
    ["seo_high_impr_min", "SEO 高曝光词最小曝光"],
    ["seo_low_ctr_max_pct", "SEO 低 CTR 机会上限 (%)"],
    ["seo_position_drop_min", "SEO 排名下滑预警位数"],
    ["no_result_search_min", "站内搜空总次数预警"],
  ];

  async function openSettingsDrawer() {
    $("settingsDrawer").classList.remove("hidden");
    const d = state.data || {};
    const isAdmin = state.role === "admin" && !IS_OFFLINE && !IS_STATIC_PAGES;

    $("drawerRoleHint").textContent = isAdmin
      ? "管理员模式：可修改诊断阈值、配置 Webhook 并触发刷新"
      : "只读模式：可查看各数据源水位与同步记录（修改配置需管理员口令）";

    const sh = d.source_health || [];
    $("sourceHealthGrid").innerHTML = sh
      .map((s) => {
        const cls = s.status === "ok" ? "ok" : s.status === "degraded" ? "warn" : "bad";
        return `<div class="watermark-item">
          <strong>${esc(s.label)}</strong>
          <div style="margin-top:4px;display:flex;justify-content:space-between;align-items:center;">
            <span class="tag ${cls}">${esc(s.status)}</span>
            <span class="mono">${esc(s.watermark_date || "—")}</span>
          </div>
        </div>`;
      })
      .join("");

    const th = d.diagnostics?.thresholds_used || {};
    $("thresholdsGrid").innerHTML = THRESHOLD_LABELS.map(
      ([k, lbl]) => `<div>
        <label class="field-label">${esc(lbl)}</label>
        <input class="input" type="number" step="any" data-key="${esc(k)}" value="${esc(th[k] ?? "")}" ${isAdmin ? "" : "disabled"} />
      </div>`
    ).join("");
    $("btnSaveThresholds").classList.toggle("hidden", !isAdmin);

    $("webhookSection").classList.toggle("hidden", !isAdmin);
    if (isAdmin) {
      try {
        const wh = await apiFetch("/api/settings/webhook");
        $("whProvider").value = wh.provider || "feishu";
        $("whUrl").value = wh.url || "";
        $("whEnabled").checked = Boolean(wh.enabled);
        $("whOnlyCritical").checked = Boolean(wh.only_when_critical);
      } catch {}
    }

    const runs = d.sync_runs || [];
    $("syncRunsList").innerHTML = runs.length
      ? `<table class="data-table">
          <thead><tr><th>类型</th><th>状态</th><th>完成时间 (本地)</th><th>成功数</th></tr></thead>
          <tbody>${runs
            .map(
              (r) => `<tr>
                <td>${esc(r.run_type)}</td>
                <td><span class="tag ${r.status === "ok" ? "ok" : "warn"}">${esc(r.status)}</span></td>
                <td class="mono">${fmtLocalTime(r.finished_at || r.started_at)}</td>
                <td class="num">${r.summary?.ok_count ?? "—"}/${r.summary?.total ?? "—"}</td>
              </tr>`
            )
            .join("")}</tbody>
        </table>`
      : `<div class="panel-sub">暂无同步记录</div>`;
  }

  init();
})();
