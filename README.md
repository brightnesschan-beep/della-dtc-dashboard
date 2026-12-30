# DELLA & BELLEZE Dual-Brand DTC Executive Decision Center (GitHub Pages)

- **Brands & Guardrails**:
  - **DELLA (`dellahome.com`)**: 规模增长，维持利润率 · 广告费占比红线 **≤17%** (MER ≥ 5.88x) · 保本 MER 3.74x
  - **BELLEZE (`belleze.com`)**: 扩大销售规模 · 广告费占比红线 **≤21%** (MER ≥ 4.76x) · 保本 MER 3.32x
- **Unified PT Date Filter**: `今日实时` | `昨日 (12-29)` | `近7天` | `近14天` | `近30天` | `本月` | `上月` | `自定义` (America/Los_Angeles PT), with 4 comparison baselines (较昨日/环比、较上周同日、较去年同期 YoY、较目标).
- **6 Executive Screens + 2 Deep Playbook Tabs**:
  1. **01 实时经营总览**: 5 hero KPIs + DELLA/BELLEZE strategy & pre-return vs net MER safety gauges + 15-row core table + Dual Profit System (Realtime Estimated vs Actual Booked MSKU + Variance) + Top 5 Anomalies / Top 5 Opportunities + AI Brief / Team Follow-ups / Leader Decisions.
  2. **02 月度目标与预测**: 13-row editable target table + visual progress bars + 6-dimension end-of-month forecast with DELLA 2025-12 seasonality & NOAA temperature anomaly adjustment.
  3. **03 全渠道流量出单**: 3 attribution perspectives (Shopify Native 12-Channel Matrix, Align v2 vs Attribuly, Platform Self-Reported) with per-channel drill-down (new/returning orders, new CAC, ATC, bounce, AOV, landing pages).
  4. **04 异常预警中心**: 5 anomaly types ranked by estimated dollar impact (`$`), multi-source findings, troubleshooting checklists, evidence drill-down, and 1-click follow-up ticket creation.
  5. **05 商品经营分析**: 5 product concentration metrics + 8 executive SKU rankings (`销售额/利润贡献/销售增长/销售下滑/广告消耗/亏损商品 TOP 20` + `高转化低流量` + `高销量低库存`) + Weekly Cross-Functional 5-Strategy Matrix + CSV export.
  6. **06 增长质量健康度**: 11 brand health metrics across 30d / 90d / YoY + 13-month trend charts (New Customers, CAC, Repurchase Rate, Non-Paid Traffic Share, Email Contribution, AI Referral).
  7. **DELLA 选型行为**: HVAC BTU/Zone mix, site search & zero-result recovery, landing page friction, installation video & external Google sizing intent.
  8. **团队跟进与经验库**: Synced follow-up tracker + 5-question optimization playbook with rigor guardrails & JSON export/import.
- **Security**: All payloads in `data/dashboard_dual_v2.enc.json` are encrypted with PBKDF2-HMAC-SHA256 (100,000 iterations) + AES-256-GCM. Zero plaintext metrics or credentials exist in this public repository.
