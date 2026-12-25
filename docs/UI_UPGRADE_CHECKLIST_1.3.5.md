# @fuyu1993/dsh-advisor-mode · 第二轮 UI 升级建议清单（1.3.5 + 1.4.0 ~ 1.4.3，UI-23 ~ UI-28）

> 审查基线：`v1.3.4`（`b40e880`，已发布，2026-12-18）  
> 审查范围：顾问设置弹窗、追问面板、运行态 dock、`consult_advisor` 工具卡、审阅历史、header / hero 胶囊  
> 依据：[`client.js`](../client.js) 的 CSS / JSX、`docs/assets/ui-v1.3.4/` 的 24 张实拍，以及 DSH 0.3.0-rc.4 的主题 token 值（v1.4.0 起按 DSH 0.4.* 复测）  
> 相关计划：[第二轮 1.3.5 + 1.4.0 ~ 1.4.3 UI 升级计划](./UI_UPGRADE_PLAN_1.3.5.md)  
> 相关前情：[第一轮 UI 建议清单（UI-01 ~ UI-22，全部已完成）](./UI_OPTIMIZATION_CHECKLIST.md)  
> 状态：**v1.3.5 已发布（UI-23，2026-12-21，commit `c926801`，tag `v1.3.5`，npm `@fuyu1993/dsh-advisor-mode@1.3.5` 为 `latest`）**；**v1.4.0 已发布（UI-24 + DSH 0.4.* 适配，2026-12-25，tag `v1.4.0` · commit `2a034b9` · npm `@fuyu1993/dsh-advisor-mode@1.4.0` 为 `latest`）**；**v1.4.1 已发布（UI-25，2026-12-25，tag `v1.4.1` · commit `33e75a7` · npm `@fuyu1993/dsh-advisor-mode@1.4.1` 为 `latest`）**；**v1.4.2 已发布（UI-26，2026-12-25，tag `v1.4.2` · commit `920c5dc` · npm `@fuyu1993/dsh-advisor-mode@1.4.2` 为 `latest`）**；**v1.4.3 已发布（UI-27、UI-28，2026-12-25，tag `v1.4.3` · commit `6ce66cc` · npm `@fuyu1993/dsh-advisor-mode@1.4.3` 为 `latest`）**，`- [x]` 只在真正做完并写明版本后才改  
> 版本线（2026-12-25 修订）：原 `v1.3.6` ~ `v1.3.9` 顺延为 `v1.4.0` ~ `v1.4.3`；`v1.4.0` 同时适配 DSH 0.4.*（工程项，不占 UI-ID，见计划）。

**版本归属速查**

| ID | 一句话 | 量 | 版本 |
| --- | --- | --- | --- |
| UI-23 | 窄屏重排：介入方式卡改单列、状态条可读 | M | v1.3.5 |
| UI-24 | 状态色与弱提示文本对比度达标 | M | v1.4.0 |
| UI-25 | 工具卡正文结构化 + 元信息本地化 + placeholder 去重 | M | v1.4.1 |
| UI-26 | 审阅历史去重：同一轮只出现一次 | M | v1.4.2 |
| UI-27 | 设置 / 追问页签的 tab / tabpanel 语义与方向键 | S | v1.4.3 |
| UI-28 | 异步错误提示可被读屏播报 | S | v1.4.3 |
| — | DSH 0.4.* 适配（工程项，不占 UI-ID） | — | v1.4.0 |

> `v1.4.0` 同版承担 DSH 0.4.* 适配：`engines.dsh` 与 README / DETAIL 兼容性声明改到 0.4.*，并在 DSH 0.4.* 上跑通 `npm test` / `npm run typecheck` / `npm run check:preset` 与真实 Web UI 冒烟；只动兼容层，不改审阅协议与工具输出。详见计划「v1.4.0」一节。

---

## P1 · 窄屏与可读性

- [x] **UI-23 · 窄屏重排：介入方式卡改单列，状态条不再被省略号吞掉**（M） · v1.3.5
  - **来源**：第一轮滚动池候选「800×480 / 窄屏 / 高缩放下弹窗与 header 的适配复查」。
  - **现状**：v1.3.4 实拍 [`settings-overview-390-touch-light.png`](./assets/ui-v1.3.4/settings-overview-390-touch-light.png)（390 CSS px，@2x）里，`.dsh-adv-mode-cards` 仍是固定的 `repeat(3,minmax(0,1fr))`（[`client.js` L608](../client.js#L608)），三张卡被压到约 1/3 宽：中文标题断成「按需咨 / 询」「定期审 / 阅」，说明文字一行只剩四五个字。状态条的 `.dsh-adv-status-main{white-space:nowrap;overflow:hidden}`（[L562](../client.js#L562)）把模式截成「按需…」，模型名也只留前缀。弹窗没有宽度降级（全 CSS 唯一的宽度规则是 header 胶囊的 `@container (max-width: 620px)`，[L494](../client.js#L494)；另两条 `@media` 都只处理 `prefers-reduced-motion`，[L510](../client.js#L510)、[L760](../client.js#L760)）；v1.3.4 截图集也没有 800×480 或 200% 缩放的图。
  - **建议**：给弹窗加一条窄屏断点（宽度媒体查询或容器查询，建议 ≤520px）：`.dsh-adv-mode-cards` 改单列，`.dsh-adv-mode-card` 变成一行标题 + 紧窄说明的卡；`.dsh-adv-statusbar` 允许 `flex-wrap`，`.dsh-adv-status-main` 取消固定 nowrap，让「顾问 / 状态 / 介入方式」留在可读位置，长模型名可省略但保留 `title` 可达；`.dsh-adv-dialog` 的 fixed 头部 / 页签 / footer 在 800×480 或放大时收紧 padding，正文仍只保留一个滚动区。纯 CSS，不用 JS `resize`。
  - **验收**：390×844（touch，2x）与 800×480 下，三张介入方式卡的标题完整、说明不按单字折行；状态条能完整读出 seat / state / 介入方式（模型可省略但有 title）；无横向滚动，选项都能滚到，底部「完成」可见；200% 缩放不破版；「单滚动区 / 唯一主按钮 / 32px 命中区」断言不回归；`test/client.test.mjs` 增加断点与 `white-space` 契约断言；补 390 与 800×480 浅深截图（含修复前）。
  - **不做**：不改弹窗分页、开关、保存逻辑；不拿掉 seat / state 来换空间；桌面 1280×900 的既有版式保持。
  - **实施（2026-12-21 · v1.3.5）**：`client.js` 新增 `@media (max-width: 520px)`（遮罩 8px、弹窗 `calc(100vw - 16px)` / `94vh`、头部 12/16/8、状态条 `flex-wrap` + `status-main{flex:1 1 0%;flex-wrap:wrap;white-space:normal}`、`status-meta{order:1;flex:0 1 auto;overflow:visible;text-overflow:clip}`、`sep-meta{display:none}`、`status-model{order:2;flex:1 1 100%}` + `title` 含完整模型名、`mode-cards{grid-template-columns:minmax(0,1fr)}`、页签 32px 与 16px 侧边 padding）与 `@media (max-height: 560px)`（头部 8/16/4、状态条 4px、页签 4px、底部 8px、正文 12/16/12 等）；无 JS resize / 内联样式。记录见 [`UI_UPGRADE_PLAN_1.3.5.md`](./UI_UPGRADE_PLAN_1.3.5.md) 的 v1.3.5 实施记录；截图 [`docs/assets/ui-v1.3.5/`](./assets/ui-v1.3.5/)（before 7 张 / after 17 张）。
  - **验证**：DSH 0.3.0-rc.4 真实 Web UI（v1.3.4 快照为基线）fixture 11/11；验收目标基线 2/8 → **9/9 PASS**，0 error：390×844 touch @2x 单列（`340px`）三卡标题单行完整、说明无单字行；状态条 `● 顾问 已开启 · 按需咨询` / `定期审阅 · 每 5 步` 完整无截断（`clipped:false`）；超长模型名 `clip:true` 且 `title` 含完整名称；800×480 三列标题完整、紧凑 padding、正文可滚到底且完成可见；640×450 / 512×300 @200% 不破版、单滚动区、完成可见、命中区无 <32px；1728×1020 / 1280×900 / 1024×600 与 v1.3.4 基线对话框区域逐像素一致。`npm test`（23 套件）、`npm run typecheck`、经 Electron 运行时的 `npm run check:preset` 通过。

- [x] **UI-24 · 状态色与弱提示文本对比度达标（浅色为主）**（M） · v1.4.0
  - **来源**：第一轮滚动池候选「深色主题对比度与状态色专项巡检」的扩展：这次审计发现浅色问题更严重。
  - **现状**：多处 12–13px 文字直接用弱色 / 状态色做 `color`：
    - `.dsh-adv-hint` 用 `label-tertiary`（[L720](../client.js#L720)）；
    - `.dsh-adv-warn` 用 `state-warn-primary`（[L719](../client.js#L719)），截图 [`settings-overview-1280-light.png`](./assets/ui-v1.3.4/settings-overview-1280-light.png) 中「与当前主模型相同…」一行即如此；
    - `.dsh-adv-error` 用 `state-error-primary`（[L660](../client.js#L660)）；
    - 采纳按钮 `data-kind=adopt` 用 `state-success-primary`（[L485](../client.js#L485)）；
    - 状态条启用态用 `state-business-primary`（[L567](../client.js#L567)），数据范围链接同 token（[L557](../client.js#L557)），选中 chip / effort 也用它（[L727-L730](../client.js#L727-L730)）。
  - **证据（静态对比度）**：用 DSH 0.3.0-rc.4 主题 token 对 `bg-module-platform`（浅 `#f5f6f7` / 深 `#353638`）按 WCAG 相对亮度计算，普通 12–13px 文字 AA 门槛 4.5:1：

    | 文字用色 | 浅色 | 深色 |
    | --- | --- | --- |
    | `label-tertiary`（#81858c / #adb2b8） | **3.42:1** | 5.67:1 |
    | `state-warn-primary`（#f59e0b） | **1.98:1** | 5.63:1 |
    | `state-error-primary`（#ec1313 / #f25a5a） | **4.16:1** | **3.68:1** |
    | `state-success-primary`（#22c55e） | **2.11:1** | 5.31:1 |
    | `state-business-primary`（#4176e6 / #7aaaff） | **3.91:1** | 5.20:1 |

    截图橙色文字采样值（245,174,55）与 token 一致。该表是静态估算，开工前必须用真实 UI 的 `getComputedStyle` 复测并覆盖实际背景。
  - **建议**：做一次「文字用色」审计后只改 CSS 用色：信息类 hint 换 `label-secondary`（浅 5.36:1）；状态色文字沿用 v1.3.3 / v1.3.4 已经采用并被认可的 `color-mix(55% state, label-primary)` 或 DSH 的 `*-label` token；不要用 `opacity` 压暗控件。选中态、按钮描边、focus ring 也要 ≥3:1。不要改 DSH 全局 token 或背景色。
  - **验收**：审计表覆盖上述 selector 与所有文字用色；12–13px 文本 ≥4.5:1，大号文字 / 非文字边线 ≥3:1；浅 / 深都实测，未修项逐条说明；`test/client.test.mjs` 增加不回归的静态断言；实施记录附 `getComputedStyle` 实测表与浅/深截图。
  - **实施（2026-12-25 · v1.4.0）**：`client.js` 仅改 CSS 用色——`label-tertiary` 的 12–14px 文本（hint、tab-reason、search-meta、group h3、recent / meta / title、spend、tool-sec、id、efforts-lbl、chips-label、chat-role、notify-status、action-done、menu-val、status-sep 等 18 条规则）改为 `label-secondary`；语义文本（warn、error、scope-link、状态条启用态、选中 chip / effort、采纳按钮）改为 `color-mix(55% state, label-primary)`（受限 badge 文字用 50% warn mix 以覆盖键盘高亮行）；状态边线（采纳、受限 badge、pill 开启、disable-confirm、dock 四个状态、tool 语义条 / badge 边线）改为不透明 55% mix；模式卡 / chip / effort 边框、状态点、开关、focus ring 原已 ≥3:1 的直接 state 色保留。未改 DSH 全局 token、背景色或布局。
  - **验证（DSH 0.4.0-alpha.1 实测）**：`npm test`（23 套件）、`npm run typecheck`、`npm run check:preset` 通过；`test/client.test.mjs` 新增 UI-24 静态契约。真实 Web UI `getComputedStyle` 合成背景后：修复前同 7 状态浅色 74 / 227、深色 4 / 228 条启用文本 <4.5:1（最低 1.96 / 4.21，26 / 3 个 class）；修复后同为 0 条，加入工具卡 + 错误态共 245 条仍 0，最低浅 4.88、深 6.09；6 视口 × 浅深 overview 0 条 <4.5:1（最低 800×480 浅色 4.82）。focus ring / 状态边线 3.91–11.63。未修项：`aria-disabled` 追问 tab 浅 3.71（WCAG 1.4.3 豁免）、`--dsw-alias-border-l2` 中性 hairline 1.25（不改 DSH 全局 token，归滚动池高对比度 / forced-colors）。审计表 `docs/assets/ui-v1.4.0/contrast.md`，截图 `docs/assets/ui-v1.4.0/{before,after}/`。

- [x] **UI-25 · 界面英文收口：工具卡正文结构化 + 审阅元信息本地化 + 追问 placeholder 去重**（M） · v1.4.1
  - **来源**：第一轮滚动池候选「文案打磨：长句、重复术语、中英文长度差异」。
  - **现状**：
    - 展开的 `AdvisorToolView` 把首行之后的全部文本原样放进一个 `<pre>`（[L3824-L3826](../client.js#L3824-L3826)、[L3894-L3898](../client.js#L3894-L3898)）。v1.3.4 实拍 [`tool-settled-expanded-1280-light.png`](./assets/ui-v1.3.4/tool-settled-expanded-1280-light.png) / [`tool-settled-expanded-390-touch-light.png`](./assets/ui-v1.3.4/tool-settled-expanded-390-touch-light.png) 里可见 `Severity: MAJOR — address this before delivering.`、`usage: 180 in / 91 out`、`advisor so far: 1 call(s), 180 in, 91 out, 14.2s`。这些是 `tools.js` 写给主模型的输出（[`tools.js` L604-L611](../tools.js#L604-L611)、[L726-L745](../tools.js#L726-L745)），不是给用户看的。
    - 审阅历史的元信息在中文界面仍拼 `in ${n}` / `out ${n}`（[L2839-L2840](../client.js#L2839-L2840)）。
    - `chatPlaceholder` 自己带了键位提示（[L194](../client.js#L194) / 英文 [L395](../client.js#L395)），下一行的 `chatKeyHint` 又说一遍（[L198](../client.js#L198) / [L399](../client.js#L399)；渲染见 [L2610-L2632](../client.js#L2610-L2632)），截图 [`chat-1280-light.png`](./assets/ui-v1.3.4/chat-1280-light.png) 可见「Enter 发送…」说了两遍。
  - **建议**：在 UI 层加纯函数拆分工具卡正文，只识别固定的协议行（`Severity: (MINOR|MAJOR|BLOCKER) — …`、`usage: …`、`advisor so far: …`），渲染成本地化的结构化行：严重度继续由头部徽标表达，本轮用量 →「输入 180 · 输出 91」，任务累计可从 `state.usage` 用现有 `formatSpend` 或本地化标签；`advice` 主文一字不改。审阅历史元信息同样改「输入 / 输出」。把 `chatPlaceholder` 里的键位提示移掉，footer 的 `chatKeyHint` 保留一处。英文 locale 同步。
  - **验收**：中文界面展开工具卡不再出现 `Severity:`、`usage:`、`advisor so far:`，也不出现 `in 180 / out 91`；主文完整；只认白名单协议行，其他行原样保留；解析失败回退原文；不把顾问文本当 HTML 注入；来源行 `tools.js` 一字不改；补拆分 / 回退 / 双语的 `test/client.test.mjs` 断言；浅深截图各一张；`npm test` + `npm run typecheck` 通过。
  - **实施（2026-12-25 · v1.4.1）**：`client.js` 新增 `parseAdvisorSpend` / `splitAdvisorToolBody` / `formatTaskSpend` 三个纯函数，只识别 Severity / usage / advisor so far 三类白名单行；本轮用量 →「本轮用量: 输入 180 · 输出 91」，任务累计 →「本任务顾问用量: 1 次调用 · 输入 180 · 输出 91 · 耗时 6.9s」（缓存 / 思考 / 费用可选字段保留）；Severity 行由头部徽标表达；主文及其他行原样保留，畸形或未知协议串回退原文，不注入 HTML。新增 `.dsh-adv-tool-usage` 样式（12px / label-secondary）。审阅历史 meta 改 `copy.spendInput` / `copy.spendOutput`（中文 输入 / 输出，英文 in / out）；`chatPlaceholder` 去键位提示（中「向顾问提问…」/ 英 "Ask the advisor…"），footer `chatKeyHint` 保留唯一一处，`aria-label` 不变；新增双语 key `toolRoundUsage` / `spendThinking`。未改 `tools.js`。
  - **验证（2026-12-25 · DSH 0.4.0-alpha.1）**：`npm test`（23 套件）、`npm run typecheck`、`npm run check:preset` 通过；`test/client.test.mjs` 新增 UI-25 行为块，`test/client-v010.test.mjs` 更新 placeholder 并断言键位提示只出现一次，`test/v120-packaging.test.mjs` 版本断言 → 1.4.1。真实 DSH 0.4 Web UI 13/13 checks PASS：工具卡展开本地化文案无 `Severity:` / `usage:` / `advisor so far:`，审阅历史 meta `… · 输入 180 · 输出 91 · …`，追问 placeholder `向顾问提问…` 且 footer 提示只出现 1 次；浅 / 深对比度扫描 0 项 <4.5:1。截图 `docs/assets/ui-v1.4.1/{before,after}/`（after 6 张 / before 4 张），报告 `verify-report.json`。
  - **不做**：不改 `tools.js` 的 `render`、输出 schema、提示词；不引入 Markdown 渲染器 / 依赖；不改采纳 / 忽略 / 追问语义。

## P1 · 信息架构与无障碍

- [x] **UI-26 · 审阅历史去重：同一轮建议只出现一次**（M） · v1.4.2
  - **来源**：本轮审计新发现（不是旧候选）。
  - **现状**：审阅历史先 `state.reviews.recent.map(...)` 渲染所有可展开条目（[L2833-L2853](../client.js#L2833-L2853)），紧接着 `dsh-adv-recent-actions` 又把所有非 clean 的轮次渲染成 `[n] summary` + `entryActions(...)`（[L2855-L2860](../client.js#L2855-L2860)）。同一轮因此出现两份 `[n] summary`：第一份给正文 / 元信息，第二份（沉在下面）才给「采纳 / 忽略 / 追问」。当前 v1.3.4 截图集没有审阅历史态，开工前先补拍；代码行已可复现。
  - **建议**：把 `entryActions(round, summary)` 并进第一份的条目里（在 `details` 内容区或摘要下方、不要嵌套进 `<summary>`）；`dsh-adv-recent` 只保留一条列表。可保留原有 `data-kind` / `data-round` / `dsh-adv-feedback-btn` 供测试定位。去掉 `dsh-adv-recent-actions` 重复区块。
  - **验收**：展开「审阅历史」后每个 round 只有一次 `[n] summary`；可点「采纳 / 忽略 / 追问」的轮数与之前一致，已表态的按钮为「已采纳 / 已忽略」禁用态，clean / `none` 轮没有表态按钮；`test/client.test.mjs` 新增同一 round summary 只出现 1 次的断言；补修复前 / 后截图（深浅）；`npm test` + `npm run typecheck` 通过。
  - **实施（2026-12-25 · v1.4.2）**：`state.reviews.recent.map(...)` 每轮只渲染一条 `[n] summary`；每条用 `.dsh-adv-recent-record` 包住「可折叠条目 + 同轮 `entryActions`」，有 body 用 `<details class="dsh-adv-recent-entry">`、无 body 用 `<div class="dsh-adv-recent-item">`。表态行放在内层 `<details>` 外的同 record 内（打开外层「审阅历史」即可见，不藏进折叠正文、不嵌 `<summary>`）；删除整个 `dsh-adv-recent-actions` 重复列表与第二份 title。谓词保持 `noConcerns !== true && severity !== 'none' && round > 0`；保留 data-kind / data-round / feedback-btn / followup-btn 与 handleFeedback / askFollowup 语义；`.dsh-adv-recent-record>.dsh-adv-entry-actions` 左缩进 12px。
  - **验证（2026-12-25 · DSH 0.4.0-alpha.1）**：`npm test`（23 套件）、`npm run typecheck`、`npm run check:preset` 通过；`test/client.test.mjs` recent fixture 扩为 6 条（有 / 无 body、noConcerns、severity none、round0）并断言 summary 文本叶 1 次 / action group 1 / 2 feedback + 1 followup（仅可表态轮）/ 无 summary 内 button / actions 在 details 外 / 旧重复块不存在；`test/client-v010.test.mjs` 扩采纳 / 忽略禁用态 / 追问回归，`test/v120-packaging.test.mjs` 版本断言 → 1.4.2。真实 DSH 0.4 UI 8/8 checks PASS（内层 details 折叠时 actions 仍 isVisible=true）；截图 `docs/assets/ui-v1.4.2/{before,after}/`（after 4 / before 2），报告 `verify-report.json`。
  - **不做**：不改后端 `/state` 的 `reviews.recent` 或采纳接口；不把交互按钮塞进 `<summary>`。

- [x] **UI-27 · 设置 / 追问页签补齐 tab / tabpanel 语义与方向键**（S） · v1.4.3
  - **来源**：本轮审计新发现（第一轮 UI-21 的 Tab 走查覆盖了焦点环，但没覆盖 tab 语义）。
  - **现状**：两个页签是 `role="tab"`、有 `aria-selected`（[L3398-L3425](../client.js#L3398-L3425)），但没有 `id`、`aria-controls`、`tabIndex`，也没有 ArrowLeft / ArrowRight 切换；[L3427](../client.js#L3427) 的 pane 没有 `role="tabpanel"` 与 `aria-labelledby`。不可用页签用 `aria-disabled` + `aria-describedby` 是有意为之，要保留。
  - **建议**：给 tab / panel 稳定 id，补 `aria-controls` / `aria-labelledby`，内容区加 `role="tabpanel"`；实现 roving tabindex 与 ← / → / Home / End（仅可用页签）；不可用页签不进入可聚焦的假 tab，仍用 `aria-describedby` 读出原因。切换后焦点留在 tab 上，不改变现有 Tab 焦点陷阱与 Escape 逻辑。
  - **验收**：两 tab 有 id / aria-controls，pane 为 tabpanel 且有 aria-labelledby；方向键可切换；未选中 tab 的 tabIndex 为 -1；不可用页签的原因仍可读；Escape 关闭、Tab 焦点环、现有行为断言不回归；`test/client.test.mjs` 增静态 + 行为断言；做一次全量 Tab 走查。
  - **不做**：不重写全站 ARIA；不改变页签可见文案与页面结构。
  - **实施（v1.4.3）**：`DIALOG_TAB_IDS` 给两个 tab 与 pane 稳定 id；tab 加 `aria-controls` / `tabIndex` / `onKeyDown`，tablist 加 `aria-label`，pane 根节点直接加 `role="tabpanel"` + 动态 `aria-labelledby`。`activeDialogTab` 归一不可用 chat 的陈旧选中；roving 只给选中可用 tab `tabIndex=0`；←/→ 循环、Home/End 取首尾并聚焦目标 tab，忽略 IME / defaultPrevented；不可用 chat 保留 `aria-disabled` + `aria-describedby`，箭头跳过、mousedown preventDefault、click 不切换；焦点陷阱过滤 `tabIndex >= 0`，summary 仍在环内。
  - **验证（v1.4.3）**：`test/client.test.mjs` 静态 + 行为块全部通过；真实 DSH 0.4 UI 40/40（方向键焦点与 aria 同步、不可用 chat 不可聚焦、首尾 Tab 环绕、Escape 回触发胶囊、全站焦点环可见）；三视图全量 Tab 走查 58 次停靠 / 50 个去重控件。证据 `docs/assets/ui-v1.4.3/verify-report.json`。

- [x] **UI-28 · 异步错误提示可被读屏播报**（S） · v1.4.3
  - **来源**：本轮审计新发现。
  - **现状**：两处错误容器只是普通 `div`：追问面板的 `chatError`（[L2605](../client.js#L2605)）和对话框的 `error`（[L3428](../client.js#L3428)）。它们是异步插进 DOM 的，读屏在保存 / 请求失败时不会主动播报。
  - **建议**：给这两处 `.dsh-adv-error` 加 `role="alert"`（必要时 `aria-atomic=true`），仅在错误出现时渲染；不要给计时 / 进度节点加 live。保持现有可见文案与位置。
  - **验收**：异步错误出现时有可被读屏读出的 alert；错误消失后节点移除；不重复播报；`test/client.test.mjs` 加断言；不改变错误文案。
  - **不做**：不改错误文案；不把 `role="alert"` 扩大到成功提示或状态栏。
  - **实施（v1.4.3）**：两处 `.dsh-adv-error` 加 `role="alert"` + `aria-atomic="true"`，仍条件渲染且文案不变；关闭弹窗与切换页签时清空 `error` / `chatError`，阻止旧 alert 重挂载；未给计时 / 进度加 live。
  - **验证（v1.4.3）**：真实 DSH 0.4 UI 中对话框校验错误与追问 HTTP 500 各只插入一次 alert，关闭重开 / 切 tab 后不重播，成功后移除；浅深对比扫描 0 个 <4.5:1；`test/client.test.mjs` 有精确静态分支与 cleanup effect 断言。

---

## 验收矩阵与回归

### 视觉 / 状态矩阵

| 维度 | 必测项 |
| --- | --- |
| 主题 | 浅色、深色 |
| 视口 | 1728×1020、1280×900、1024×600、**800×480**、**390×844 touch（@2x）**、**200% 缩放** |
| 顾问状态 | 关闭；`on_demand` 已启用；`hybrid` 已启用；运行中；`no_concerns`；`advice`（含 blocker）；`unavailable`；`cancelled`；受限路由；同模型提示；无可用模型 / 搜索无结果 |
| 入口 | hero 胶囊、header 胶囊、模型菜单「顾问」、`/advisor` 命令、工具卡「追问顾问」 |
| 新证据 | v1.3.4 缺的 800×480 与设置弹窗深色图；UI-26 的审阅历史态 |

### 自动化回归

- 每轮运行 `npm test`（23 个套件）与 `npm run typecheck`，并更新相关 `test/client.test.mjs` 的 CSS / 行为断言；`v1.4.0` 起在 DSH 0.4.* 上运行，并跑 `npm run check:preset` 与真实 Web UI 冒烟。
- 新增静态契约：窄屏断点存在、`dsh-adv-status-main` 不再固定 nowrap、对比度用色不直接回退到低对比 token（v1.4.0 已实现：18 个弱文本选择器用 `label-secondary`、语义文本 / 状态边线用 55% mix、无裸 `color:var(--dsw-alias-state-*)`）、tab 有 `aria-controls` / `tabpanel`、错误容器有 `role="alert"`。
- 新增行为契约：UI-25 的正文拆分 / 回退（纯函数）、UI-26 的 summary 唯一性 / 表态按钮数、UI-27 的方向键与 roving tabindex、UI-28 的 alert 节点。
- 保留 v1.2.2 起的弹窗高度与模型列表可见性断言；保留 v1.3.0 的单滚动区 / 唯一主按钮 / 状态条断言、v1.3.1 的字号与按钮刻度、v1.3.4 的 focus-visible / ≥32px / reduced-motion / IME 断言。

### 版本落地批次

见 [第二轮 1.3.5 + 1.4.0 ~ 1.4.3 UI 升级计划](./UI_UPGRADE_PLAN_1.3.5.md)：

- `v1.3.5`：UI-23（窄屏与小视口，已发布）
- `v1.4.0`：DSH 0.4.* 适配（工程项，不占 UI-ID）+ UI-24（浅色对比度与状态色）——已发布
- `v1.4.1`：UI-25（界面英文收口）——已发布
- `v1.4.2`：UI-26（审阅历史去重）——已发布
- `v1.4.3`：UI-27、UI-28（对话框无障碍收尾）——已发布
- `v1.4.4+`：回滚动池，不预设

## 仍未立项的候选（滚动池，不承诺）

- 高对比度 / forced-colors 模式的适配与系统字号放大复查。
- 审阅历史的搜索 / 筛选（若条目继续变长）。
- 空状态与首次使用引导（不新增功能，只做展示）。
- DSH 更新后新增的槽位 / 主题 / 控件的同套 token 接入。
- 更多 `prefers-reduced-motion` 之外的动效细化、滚动位置恢复等交互打磨。

> 这些只是候选，遵守第一轮滚动规则：先登记，再等到有截图、有验收、有可用性证据时才认领版本；本轮不为它们占 UI-ID。
