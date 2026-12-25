# @fuyu1993/dsh-advisor-mode · 1.3.5 + 1.4.0 ~ 1.4.3 第二轮 UI 升级计划

> 规划基线：`v1.3.4`（已发布，commit `b40e880`；规划文档 commit `7fe03d5`，2026-12-18；2026-12-25 修订：版本线改到 `1.4.*`，`v1.4.0` 适配 DSH 0.4.*）  
> 版本线：**`v1.3.5` 已发布；原 `v1.3.6` ~ `v1.3.9` 顺延为 `v1.4.0` ~ `v1.4.3`**；其中 `v1.4.0` 适配 DSH 0.4.*；不再发布 `v1.3.6+`。做完这四个版本后回到滚动池，不封版。  
> 输入清单：[第二轮 UI 升级建议清单（UI-23 ~ UI-28）](./UI_UPGRADE_CHECKLIST_1.3.5.md)  
> 前情：[第一轮 1.3.* UI 优化计划](./UI_OPTIMIZATION_PLAN.md)（UI-01 ~ UI-22 已在 v1.3.0 ~ v1.3.4 完成）  
> 状态：**v1.3.5 已发布（UI-23，2026-12-21，tag `v1.3.5` · commit `c926801` · npm `@fuyu1993/dsh-advisor-mode@1.3.5` 为 `latest`）**；**v1.4.0 已发布（2026-12-25，tag `v1.4.0` · commit `2a034b9` · npm `@fuyu1993/dsh-advisor-mode@1.4.0` 为 `latest`；UI-24 + DSH 0.4.* 适配）**；**v1.4.1 已发布（2026-12-25，tag `v1.4.1` · commit `33e75a7` · npm `@fuyu1993/dsh-advisor-mode@1.4.1` 为 `latest`；UI-25）**；**v1.4.2 已发布（2026-12-25，tag `v1.4.2` · commit `920c5dc` · npm `@fuyu1993/dsh-advisor-mode@1.4.2` 为 `latest`；UI-26）**；**v1.4.3 已发布（2026-12-25，tag `v1.4.3` · commit `6ce66cc` · npm `@fuyu1993/dsh-advisor-mode@1.4.3` 为 `latest`；UI-27、UI-28）**（进度看板见下）

## 1. 复盘：v1.3.4 之后还剩什么

第一轮已经把弹窗骨架、视觉刻度、模型选择、运行态表面、工具卡与无障碍基线做完。本轮的审计不是推倒重来，只在 v1.3.4 的结构上处理六处仍然可见的问题；全部以 `client.js` 的 CSS / JSX 与 v1.3.4 实拍为证据（逐条见建议清单）。

1. **窄屏仍按桌面排版。** 390 宽实拍里三张介入方式卡仍是三列（[client.js L608](../client.js#L608)），标题断成「按需咨 / 询」；状态条的 `white-space:nowrap`（[L562](../client.js#L562)）把模式截成「按需…」。弹窗没有宽度断点（全 CSS 唯一的宽度规则是 header 胶囊的 `@container (max-width: 620px)`，[L494](../client.js#L494)），v1.3.4 截图集也没有 800×480 / 200% 缩放。
2. **浅色主题有几处文字对比度不够。** `label-tertiary` 的 hint 约 3.42:1；直接当文字用的 `state-warn-primary` 约 1.98:1、`state-success-primary` 约 2.11:1、`state-error-primary` 约 4.16:1、`state-business-primary` 约 3.91:1（background 均为 `bg-module-platform`）。12–13px 正文的 AA 门槛是 4.5:1。数据来自 DSH 0.3.0-rc.4 主题 token 的静态计算，开工前需用真实 UI 的 `getComputedStyle` 复测。
3. **主模型才需要看的英文协议文案漏进了界面。** 展开后的工具卡把 `Severity: MAJOR — …`、`usage: 180 in / 91 out`、`advisor so far: …` 原样塞进一个 `<pre>`（[L3824-L3826](../client.js#L3824-L3826)、[L3894-L3898](../client.js#L3894-L3898)）；审阅历史元信息还在中文里用 `in 180 · out 91`（[L2839-L2840](../client.js#L2839-L2840)）。追问输入框的 placeholder 与 footer 又重复了一遍键位提示（[L194-L198](../client.js#L194-L198)）。
4. **审阅历史把同一轮显示两遍。** 先按 `recent` 渲染一次可展开条目，又在 `recent-actions` 为所有非 clean 的轮次再渲染一次 `[n] summary` + 表态按钮（[L2833-L2860](../client.js#L2833-L2860)）。用户要往下滚到第二份列表才知道哪里能点「采纳 / 忽略 / 追问」。
5. **无障碍还剩两处语义缺口。** 设置 / 追问页签有 `role="tab"`，但没有 `aria-controls`、`tabIndex` 与左右方向键，内容区也没有 `role="tabpanel"`（[L3398-L3427](../client.js#L3398-L3427)）；异步错误只插入了普通 `div`（[L2605](../client.js#L2605)、[L3428](../client.js#L3428)），读屏不会主动播报。
6. **验证基线还在，但没覆盖新视口。** v1.3.4 目录有 24 张实拍，缺 800×480 与设置弹窗的深色图。`npm test` 的 23 个套件与 `npm run typecheck` 在规划时均通过，本轮所有改动仍以它们为回归门槛，并补上视觉基线（见 G-01）。

## 2. 迭代原则

- **版本线改到 `1.4.*`。** `v1.3.5` 已发布；其后原 `v1.3.6` ~ `v1.3.9` 顺延为 `v1.4.0` ~ `v1.4.3`；`v1.4.0` 同时承担 DSH 0.4.* 适配（工程项，不占 UI-ID），不再排 `v1.3.6+`。后续新功能 / 协议行为另议 `1.5.0`。
- **一个 patch 一个主题。** 每轮只做一组相关问题，最多 **1 个 M 或 2 个 S**（见建议清单的量级标注）。做不完就顺延版本号，不往同一次发布里加塞。
- **每轮至少 1 个用户看得见的改善。** 纯工程项不单占版本；放「跨轮工程护栏」或本轮 DoD。
- **只改 UI（v1.4.0 例外：DSH 0.4.* 适配）。** 不动 `core.js` / `runner.js` / `prompts.js` / `tools.js` 的协议与输出，不新增功能、不新增依赖；不重排 v1.3.0 ~ v1.3.4 已验收的弹窗骨架、单滚动区和唯一主按钮约定。v1.4.0 的 DSH 0.4.* 适配只改兼容层（`engines.dsh`、宿主挂载契约、`check:preset` 与文档），不碰审阅协议。
- **先证据后动手。** 每条开工前必须有：UI-ID、现状截图或可复现的 DOM / 计算式、代码位置、验收标准、明确不做的内容（DoR）。
- **门槛驱动。** 上一轮出口全部勾选才开下一轮；未达成就顺延版本号。

## 3. 版本总览

| 版本 | 主题 | 清单项 | 量 | 主要结果 | 出口一句话 |
| --- | --- | --- | --- | --- | --- |
| **v1.3.5** | 窄屏与小视口 | UI-23 | M | 介入方式卡窄屏改单列；状态条允许换行；800×480 / 200% 缩放可读 | 390 宽与 800×480 下关键状态文案完整可读 |
| **v1.4.0** | DSH 0.4.* 适配 + 浅色对比度与状态色 | DSH 0.4.*；UI-24 | M | 兼容 DSH 0.4.*；hint、警告、错误、采纳、选中态等文字过 AA | DSH 0.4.* 下兼容校验与真实 UI 通过；两主题信息文本 ≥4.5:1，数值有记录 |
| **v1.4.1** | 界面英文收口 | UI-25 | M | 工具卡正文与审阅元信息结构化、本地化；去掉重复键位提示 | 中文界面不再露出协议英文 |
| **v1.4.2** | 审阅历史去重 | UI-26 | M | 每轮建议只在审阅历史中出现一次，正文、元信息、表态在同一处 | 同轮不再出现两个 `[n] summary` |
| **v1.4.3** | 对话框无障碍收尾 | UI-27、UI-28 | 2S | tab / tabpanel 语义 + 方向键；异步错误可被读屏播报 | 键盘和读屏能正确理解页签与错误 |

> 量级 S / M / L 沿用第一轮建议清单的定义，只表示相对改动量，不是工期承诺。
>
> `v1.4.4+` 不在本次承诺里：这四个版本完成后回到 [第一轮 UI 计划](./UI_OPTIMIZATION_PLAN.md#L194) 的滚动池，再按「每次一个最小主题」认领；不封版。

## 4. 进度看板（实施时更新）

| 版本 | 状态 | 开始日期 | 发布 commit / 备注 |
| --- | --- | --- | --- |
| v1.3.5 | 已发布 | 2026-12-21 | commit `c926801` · tag `v1.3.5` · npm `@fuyu1993/dsh-advisor-mode@1.3.5`（tag 触发 publish workflow 成功，CI 通过）· 截图 `docs/assets/ui-v1.3.5/` |
| v1.4.0 | 已发布 | 2026-12-25 | commit `2a034b9` · tag `v1.4.0` · npm `@fuyu1993/dsh-advisor-mode@1.4.0` 为 `latest`（tag 触发 publish workflow 成功，CI 通过；registry time 2026-12-25T05:33:52.167Z）· 截图 `docs/assets/ui-v1.4.0/` |
| v1.4.1 | 已发布 | 2026-12-25 | commit `33e75a7` · tag `v1.4.1` · npm `@fuyu1993/dsh-advisor-mode@1.4.1` 为 `latest`（tag 触发 publish workflow 成功，CI 通过；registry time 2026-12-25T06:05:03.557Z）· 截图 `docs/assets/ui-v1.4.1/` |
| v1.4.2 | 已发布 | 2026-12-25 | commit `920c5dc` · tag `v1.4.2` · npm `@fuyu1993/dsh-advisor-mode@1.4.2` 为 `latest`（tag 触发 publish workflow 成功，CI 通过；registry time 2026-12-25T06:31:41.887Z）· 截图 `docs/assets/ui-v1.4.2/` |
| v1.4.3 | 已发布 | 2026-12-25 | commit `6ce66cc` · tag `v1.4.3` · npm `@fuyu1993/dsh-advisor-mode@1.4.3` 为 `latest`（tag 触发 publish workflow 成功，CI 通过；registry time 2026-12-25T07:36:18.582Z）· 截图 `docs/assets/ui-v1.4.3/` |
| v1.4.4+ | 滚动池 | — | 不预设，回第一轮滚动规则 |

---

## 5. 版本明细

### v1.3.5 · 窄屏与小视口

**目标**：在 390 宽的触屏、800×480 的小窗口和 200% 缩放下，弹窗仍能看清「谁、开没开、怎么介入」，而不是把桌面三列硬压成三条窄柱。

- [x] **UI-23** 窄屏重排：介入方式卡改单列，状态条不再被省略号吞掉（M） · v1.3.5

**建议顺序**：UI-23 一次做完。先在窄屏断点里重排 layout，再处理状态条的截断，最后补 800×480 / 200% 的回归截图。

**本轮出口**

- [x] 390×844（touch @2x）与 800×480 下，三张介入方式卡标题完整、说明不按单字折行；无横向滚动，正文只有一个滚动区，底部「完成」仍在视口内。
- [x] 状态条可完整读出「顾问 · 状态 · 介入方式」；模型名可省略，但有 title 可达；当前被截成「按需…」的形态消失。
- [x] 200% 缩放下不破版；既有 32px 命中区、唯一主按钮与单滚动区断言不回归。
- [x] `test/client.test.mjs` 增加窄屏 CSS 契约；补 390 / 800×480 浅深色以及修复前后的截图，存 `docs/assets/ui-v1.3.5/`。
- [x] `npm test`（23 套件）与 `npm run typecheck` 通过。

**实施记录（2026-12-21 · v1.3.5）**

- 代码：`client.js` 仅改 Web UI（未改 `core.js` / `runner.js` / `prompts.js` / `tools.js`）。新增两条纯 CSS 媒体查询：`@media (max-width: 520px)`——`.dsh-adv-overlay{padding:8px}`、`.dsh-adv-dialog{width:min(600px,calc(100vw - 16px));height:min(94vh,760px);max-height:calc(100vh - 16px)}`、头部 `12px 16px 8px`、状态条 `flex-wrap:wrap;gap:8px 12px;padding:8px 16px`、`.dsh-adv-status-main{flex:1 1 0%;flex-wrap:wrap;white-space:normal;overflow:visible;row-gap:4px}`、`.dsh-adv-status-meta{order:1;flex:0 1 auto;min-width:0;overflow:visible;text-overflow:clip}`、`.dsh-adv-status-sep-meta{display:none}`、`.dsh-adv-status-model{order:2;flex:1 1 100%;min-width:0;text-align:left}`（保留基类 `text-overflow:ellipsis`）、`.dsh-adv-mode-cards{grid-template-columns:minmax(0,1fr)}`、页签 `min-height:32px;padding:4px 12px`、正文 / 模型页 / 搜索栏 / 分组标题 / 行 / 错误 / 底部 / 追问区 padding 收紧到 16px 侧边；`@media (max-height: 560px)`——遮罩 8px、弹窗 `height:min(94vh,760px);max-height:calc(100vh - 16px)`、头部 `8px 16px 4px;gap:0`、状态条 4px、页签 4px、页签按钮 32px、正文 `12px 16px 12px;gap:12px`、mode card `8px 12px`、底部 `8px 16px` 等。JSX 两处小改：状态模型按钮 `title` → `${copy.modelLabel}: ${modelSummaryText}`；`sep2` 增加 `dsh-adv-status-sep-meta` 类。桌面（>520px 宽且 >560px 高）不命中任何新规则。
- 测试：`test/client.test.mjs` 新增 v1.3.5 静态契约（两条媒体查询存在；窄屏单列网格、状态条 wrap、`status-main` 去 nowrap 且 `flex:1 1 0%`、`status-meta` 不省略、`sep-meta` 隐藏、模型独占一行且基类仍省略、短视口头部 / 状态条 / 页签 / 底部 padding 与 32px 页签命中区、无 JS resize 监听、断点内无 `overflow-y:auto`）与行为断言（状态模型 `title='顾问模型: M4'`、两个 sep 均在 DOM 且带 `dsh-adv-status-sep-meta`）。`test/v120-packaging.test.mjs` 版本断言 → 1.3.5。23 套件不变。
- 验证：`npm test`（23 套件）、`npm run typecheck`、`DSH_NODE_EXECUTABLE="/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness" npm run check:preset` 通过。DSH 0.3.0-rc.4 真实 Web UI（隔离 `DSH_HOME` + 本地假 OpenAI，`/tmp/adv-ui-135-fixture`，v1.3.4 快照为 before 基线）：fixture 检查 11/11；UI-23 验收目标基线 2/8 → **实现后 9/9 PASS，0 error**。实测：390×844 touch @2x 模式卡 `grid-template-columns: 340px`（1 列）、三卡标题单行完整、说明 1 / 1 / 2 行（每行 ≥23 字、无单字行）；状态条 `flex-wrap:wrap`、`status-main` `white-space:normal`，`顾问 / 已开启 / 按需咨询` 与 `定期审阅 · 每 5 步` 均完整（`clipped:false`），模型独占一行 `w=340`；超长模型名 fixture 下 `clip:true` 且 `title='顾问模型: 超长名称模型 · DeepSeek V4.1 Flash 超长版本名称（窄屏省略号与提示验证专用）'`，开关仍固定在右侧；800×480 保持三列（`183.328px ×3`）、头部 8px / 状态条 4px / 页签 4px（h=32）/ 底部 8px，正文 245px 可滚到最后一项；640×450 与 512×300（200% 缩放）弹窗完整位于视口内、无横向滚动、唯一滚动容器（`.dsh-adv-body`）、完成按钮在视口与弹窗内、命中区无 <32px；1728×1020 / 1280×900 / 1024×600 保持原 padding 与 nowrap。对话框区域像素对比：1280×900 与 1024×600 浅 / 深 4 张 `inside: 0`（差异仅在遮罩后的背景页，284–293 px）。截图：`docs/assets/ui-v1.3.5/before/`（7 张）与 `after/`（17 张：390×844 浅 / 深 / 混合 / 超长模型 / 滚到底、800×480 浅 / 深 / 滚到底、640×450 浅 / 深、512×300 浅、1728×1020 浅、1280×900 浅 / 深、1024×600 浅 / 深）。
- 状态矩阵：本轮 CSS 只新增两条响应式媒体查询，桌面宽高（>520px 宽且 >560px 高）不命中；真机探针实测了已启用 `on_demand`、`hybrid`、超长模型名与关闭/开启的渲染分支（弹窗概览），其余运行态 / dock / 工具卡未被本轮改动触及，由 23 套件与桌面像素一致佐证，未在真机上逐态重新截图。
- 发布：`package.json` → `1.3.5`，README 增加 v1.3.5 小节；提交 `c926801` 并推送 `main` / tag `v1.3.5`；GitHub Actions `publish` 由 tag 触发成功（job 27s），npm `@fuyu1993/dsh-advisor-mode@1.3.5` 已成为 `latest`（npm registry time `2026-12-21T03:57:26.358Z`）。

**风险 / 不做**

- 不要用 JS `resize` 监听或内联样式换布局；用 CSS 媒体 / 容器查询，桌面 1280×900 的现有截图应逐像素基本不变。
- 不要拿掉状态信息来换空间；模型名可省略，seat / state / 介入方式不能。
- 不动弹窗的分页、开关、保存逻辑。

### v1.4.0 · DSH 0.4.* 适配 + 浅色对比度与状态色

**目标**：先让插件在 DSH 0.4.* 上可加载并通过兼容校验，再完成「浅色发灰、发黄、发绿看不清」的说明文字与语义文字对比度修复，达到 WCAG AA；不改变原有层级，只改文字可用色。

- [x] **DSH 0.4.* 适配**（工程项，不占 UI-ID，与 UI-24 同版）
  - `package.json` 的 `engines.dsh` 与 README / `docs/DETAIL.md` 的兼容性声明改到 DSH 0.4.*（0.4.x 可加载；是否继续兼容 0.3.x 按实测写明）。
  - 在 DSH 0.4.* 上跑通 `npm test`、`npm run typecheck`、`npm run check:preset`，并用真实 Web UI 冒烟设置弹窗、启用、审阅、工具卡、追问、审阅历史。
  - 若 DSH 0.4 的宿主契约有变化：只改兼容层（宿主挂载、契约检查脚本、兼容矩阵文档）并逐条写明；不碰审阅协议与工具输出，不借机加功能。

- [x] **UI-24** 状态色与弱提示文本对比度达标（浅色为主）（M） · v1.4.0

**建议顺序**：先在 DSH 0.4.* 上跑通挂载 / 兼容校验与真实 UI 冒烟，确认宿主契约变化只落在兼容层；再出对比度审计表（选择器 / token / 实际背景 / 两主题比值），再改 token 用法，最后把复测方法与数字写回实施记录。

**本轮出口**

- [x] `engines.dsh`、README 与 `docs/DETAIL.md` 的兼容性说明声明适配 DSH 0.4.*；DSH 0.4.* 上 `npm test`、`npm run typecheck`、`npm run check:preset` 与真实 Web UI 冒烟通过，需要改的宿主兼容层逐条记入实施记录。
- [x] 审计表覆盖 `.dsh-adv-hint`、`.dsh-adv-warn`、`.dsh-adv-error`、采纳按钮、状态条启用态、选中 chip / effort、数据范围链接等所有文字用色。
- [x] 12–13px 普通文本对比度 ≥ 4.5:1；大号文字 / 非文字边线 ≥ 3:1；浅色与深色都实测。当前「未达标」项全部转绿，未修的项逐条写明理由并给期限。
- [x] 不改 DSH 全局 token、不改背景色；沿用现有 `color-mix(state 55%, label-primary)` 或 `label-secondary` 等已验证的文本用色方式。
- [x] `test/client.test.mjs` 增加不回归的静态断言；实施记录附 `getComputedStyle` 实测表；浅 / 深截图都有。
- [x] `npm test` 与 `npm run typecheck` 通过。

**实施记录（2026-12-25 · v1.4.0）**

- DSH 0.4.* 适配：`package.json` 版本 → `1.4.0`，`engines.dsh` 从 `^0.3.0-rc.1` → `^0.4.0-alpha.1`；README 顶部与 `docs/DETAIL.md` 的兼容性声明改到 DSH 0.4.0-alpha.1 及以上的 0.4.x（0.3.x 及以下明确拒绝加载）；`scripts/check-preset.mjs`、`.github/workflows/ci.yml` 的契约检查安装范围与名称同步，`dsh-compat.yml` 的 dist-tag 矩阵新增 `alpha`。对照 DSH 0.4.0-alpha.1 升级指南（`v0.3.0-rc.4` 与 `v0.4.0-alpha.1` 两节）核对了插件使用的 `tools` / `systemPrompt` / `agentPresets` / `session/event` / `agent/*` / `tools/*` 事件：没有条目触及；0.4.0-alpha.1 下 `check:preset` 的 Host 挂载、legacy-preset、exports/files、`@deepseek-ai/dsh-tools` 与 `dsh-system-prompt` 动态 section 契约全部通过，无兼容层代码改动。0.4 下旧 `engines.dsh` 会直接跳过插件加载（实测跳过后改声明即正常加载）。
- UI-24：`client.js` 仅改 CSS 用色。`label-tertiary` 的 12–14px 文本统一改 `label-secondary`（`.dsh-adv-hint`、`.dsh-adv-tab-reason`、`.dsh-adv-model-row-action`、`.dsh-adv-recent-title`、`.dsh-adv-search-meta`、`.dsh-adv-group h3`、`.dsh-adv-recent` / `.dsh-adv-recent-meta`、`.dsh-adv-tool-sec`、`.dsh-adv-id`、`.dsh-adv-spend`、`.dsh-adv-chips-label`、`.dsh-adv-efforts-lbl`、`.dsh-adv-chat-role`、`.dsh-adv-notify-status`、`.dsh-adv-action-done`、`.dsh-adv-menu-val`、`.dsh-adv-status-sep` 等）；语义文本改 `color-mix(55% state, label-primary)`（`.dsh-adv-warn`、`.dsh-adv-error`、`.dsh-adv-scope-link`、状态条启用态、选中 chip / effort、采纳按钮；受限 badge 文字用 50% warn mix 以覆盖键盘高亮行）；状态边线（采纳按钮、受限 badge、pill 开启、disable-confirm、dock 四个状态、tool 语义条 / badge 边线）统一为不透明 55% mix；不变的直接 state 色（选中卡 / chip / effort 边框、状态点、开关、focus ring）实测均 ≥3:1。未改 DSH 全局 token、背景色与布局。
- 测试：`test/client.test.mjs` 更新旧颜色断言并新增 v1.4.0 UI-24 静态契约（18 个弱文本选择器为 `label-secondary`；除 icon / `aria-disabled` 外不得有 `label-tertiary` 文字；语义文本必须为 55% mix；不得有裸 `color:var(--dsw-alias-state-*)`；选中 / 警告 / pill / dock 状态边线 ≥3:1 的 55% 混色）；`test/v120-packaging.test.mjs` 版本断言 → 1.4.0。23 套件不变。
- 验证：`npm test`（23 套件）、`npm run typecheck`、`npm run check:preset`（本机 DSH 0.4.0-alpha.1）通过；真实 DSH 0.4.0-alpha.1 Web UI（隔离 `DSH_HOME` + 本地 fake provider）按 `getComputedStyle` 合成背景后实测：修复前相同 7 状态浅色 74 / 227、深色 4 / 228 条启用文本 <4.5:1；修复后同为 0 条（加入工具卡 major / 错误态共 245 条仍 0），浅色最低 4.88（选中卡说明）、深色最低 6.09（error）；6 个视口 × 浅 / 深 overview 均 0 条 <4.5:1（最低 800×480 浅色 4.82 `.dsh-adv-field-label`）；focus ring、选中 / 状态边线实测 3.91–11.63。审计表与原始数据见 `docs/assets/ui-v1.4.0/contrast.md` / `contrast-audit.json`。未修项：`aria-disabled` 追问 tab 3.71（WCAG 1.4.3 豁免）、`--dsw-alias-border-l2` 中性 hairline 1.25（不改 DSH 全局 token，归滚动池高对比度 / forced-colors）。
- 截图：`docs/assets/ui-v1.4.0/before/`（10 张：1280×900 浅 / 深 overview 及 models / chip / chat / dock / history / tool 状态）与 `after/`（27 张：1728×1020、1280×900、1024×600、800×480、640×450 zoom200、390×844 touch × 浅 / 深 overview，另 models / chip / error 浅深与 chat / dock / history / tool 展开态）。
- 发布：已推送 `main` 与 tag `v1.4.0`（实现 commit `2a034b9`）；publish workflow 成功，npm `@fuyu1993/dsh-advisor-mode@1.4.0` 已成为 `latest`（registry time 2026-12-25T05:33:52.167Z）；CI 通过；README 增加 v1.4.0 小节。

**风险 / 不做**

- DSH 0.4.* 适配只改兼容层与兼容声明；不顺手引入 0.4 的新能力，不改审阅协议 / 工具输出。
- 不要用 `opacity` 压暗整个控件；不要为了让一个警告更显眼而把全站状态色改成深色。
- 不改变状态语义（warn / error / success / business）和现有 icon + 文案 + 颜色的三重编码。

### v1.4.1 · 界面英文收口（工具卡 / 用量 / 追问）

**目标**：写给主模型的协议文案留在模型上下文里，用户看到的工具卡与审阅记录说人话；不改 `tools.js` 的输出协议。

- [x] **UI-25** 工具卡正文结构化 + 审阅元信息本地化 + 追问 placeholder 去重（M）

**建议顺序**：先在 UI 里写纯函数拆分工具卡正文并补单元测试，再改审阅历史和 placeholder 的文案，最后双语截图。

**本轮出口**

- [x] 中文界面展开工具卡时，不再原样显示 `Severity:`、`usage:`、`advisor so far:`；严重度继续由头部徽标表达，本轮用量 / 任务累计用量有中文本地化标签。
- [x] 审阅历史元信息不再出现 `in 180 · out 91` 这样的英文单位，改用 `输入 / 输出`；英文界面仍自然。
- [x] 追问面板的 placeholder 与 footer 只保留一处键位提示；输入框 `aria-label` 不变。
- [x] 建议主文一字不少；只改 UI 展示层，解析白名单以外的行必须原样保留；解析失败回退原文。不得把顾问返回的文本当 HTML 注入。
- [x] 新增 `test/client.test.mjs` 的拆分 / 回退 / 双语断言；浅深色截图各一张。
- [x] `npm test` 与 `npm run typecheck` 通过。

**实施记录（2026-12-25 · v1.4.1）**

- 工具卡：`client.js` 新增 `parseAdvisorSpend`、`splitAdvisorToolBody`、`formatTaskSpend` 三个纯函数；只识别 `Severity: (MINOR|MAJOR|BLOCKER) — …`（行首或 ` · ` 连接 note 的末尾）、`usage: N in / M out`、`advisor so far: …` 三类白名单行。`usage` →「本轮用量: 输入 N · 输出 M」；`advisor so far` →「本任务顾问用量: n 次调用 · 输入 x · 输出 y [（p% 缓存）] [· 思考 z] [· 耗时 t s] [· ~$cost]」；Severity 行由头部徽标表达；主文 / 白名单外行原样保留，畸形或未知协议串回退整段原文。新增 `.dsh-adv-tool-usage` 样式（12px，label-secondary）。未改 `tools.js`（render / schema / prompts 零改动）。
- 文案：审阅历史 meta 的 `in/out` 改 `copy.spendInput` / `copy.spendOutput`（中文「输入 / 输出」，英文保持 in / out）；`chatPlaceholder` 去掉键位提示（中「向顾问提问…」/ 英 "Ask the advisor…"），footer `chatKeyHint` 保留唯一一处，`aria-label` 不变。新增双语 copy keys `toolRoundUsage` / `spendThinking`。
- 测试：`test/client.test.mjs` 新增 v1.4.1 行为块（完整主文保真、组合 note 的 Severity 去除、仅整行 `usage:` 匹配、字面 `literal usage:` 保留、畸形 usage / advisor so far 回退原文、`<img>`/`<b>` 文本不注入 HTML、中文 round/task 用量格式、英文 `Round usage: in 180 · out 91` 与 `Advisor spend (this task): ...`、英文审阅历史 `in 900 · out 120`、英文 placeholder / footer）；`test/client-v010.test.mjs` 更新 placeholder 断言并新增「键位提示只出现一次」；`test/v120-packaging.test.mjs` 版本断言 → 1.4.1。23 套件不变。
- 验证：`npm test`（23 套件）、`npm run typecheck`、`npm run check:preset` 通过。真实 **DSH 0.4.0-alpha.1** Web UI（隔离 `DSH_HOME` + 本地 fake provider）13/13 检查通过：展开 `consult_advisor` 工具卡显示「本轮用量: 输入 180 · 输出 91」「本任务顾问用量: 1 次调用 · 输入 180 · 输出 91 · 耗时 6.9s」，无 `Severity:` / `usage:` / `advisor so far:`；审阅历史 meta `按需咨询 · 重要 · 6.9s · 输入 180 · 输出 91 · deepseek-v4.1-flash`；追问 placeholder `向顾问提问…`、footer `Enter 发送` 只出现 1 次；浅深文本对比扫描无 <4.5:1 项。截图 `docs/assets/ui-v1.4.1/after/`（浅深 × tool-expanded / review-history / chat-placeholder 共 6 张）与 `before/`（v1.4.0 状态 4 张）；验证报告 `docs/assets/ui-v1.4.1/verify-report.json`。
- 发布：已推送 `main` 与 tag `v1.4.1`（实现 commit `33e75a7`）；publish workflow 成功，npm `@fuyu1993/dsh-advisor-mode@1.4.1` 已成为 `latest`（registry time 2026-12-25T06:05:03.557Z）；CI 通过。

**风险 / 不做**

- 不改 `tools.js` 的 `render`、输出 schema 或任何提示词；这是展示层问题。
- 不做完整的 Markdown 渲染器，不引入依赖；**不把模型返回的内容当 HTML**。
- 不改「采纳 / 忽略 / 追问」语义和打分规则。

### v1.4.2 · 审阅历史去重

**目标**：在「高级与历史 → 审阅历史」里，一轮建议只说一遍；正文、元信息与表态按钮围绕同一个条目。

- [x] **UI-26** 审阅历史去重：合并 `recent-actions` 重复列表到原条目（M）

**建议顺序**：UI-26 一次做完。先合并渲染结构，再补「一次出现」的断言与表态回归，最后 screenshot。

**本轮出口**

- [x] 展开「审阅历史」后，每个 round 只有一次 `[n] summary`；可展开正文的条目与表态按钮不再分居两份列表。
- [x] 采纳 / 忽略 / 追问仍可用；已表态后的「已采纳 / 已忽略」禁用态与 `userAction` 正常；clean / `none` 轮没有表态按钮。
- [x] `test/client.test.mjs` 统计断言：同一 round 的 summary 节点出现 1 次，`data-kind` 按钮数等于可表态轮数；原来断言更新后仍通过。
- [x] 补「修复前 / 修复后」的审阅历史截图（深色浅色各一组，需先补当前缺失的历史态截图）。
- [x] `npm test` 与 `npm run typecheck` 通过。

**实施记录（2026-12-25 · v1.4.2）**

- 审阅历史：`state.reviews.recent.map(...)` 每轮只渲染一条 `[n] summary`；用 `.dsh-adv-recent-record` 包裹「可折叠条目 + 同轮 `entryActions`」。有 body 的条目为 `<details class="dsh-adv-recent-entry">`（summary → meta → body），无 body 的条目为 `<div class="dsh-adv-recent-item">`（标题 → meta）；两者都把表态行放在**内层 `<details>` 外的同 record** 内，所以外层「审阅历史」一展开即可见按钮，不会先藏在折叠正文里，也没有按钮嵌进 `<summary>`。删除整个 `dsh-adv-recent-actions` 重复列表（含第二份 title / action group）。selection 谓词保持 `item.noConcerns !== true && item.severity !== 'none' && typeof item.round === 'number' && item.round > 0`；保留 `data-kind` / `data-round` / `.dsh-adv-feedback-btn` / `.dsh-adv-followup-btn` 与 handleFeedback / askFollowup 语义。新增 `.dsh-adv-recent-record>.dsh-adv-entry-actions{padding-left:12px}` 对齐。
- 测试：`test/client.test.mjs` 的 recent fixture 扩为 6 条（有 / 无 body、noConcerns、severity none、round 0）；断言每轮 `[n] summary` 文本叶节点恰 1 次、6 个 record / entry 容器（details vs div）、actions 在 record 内而在内层 details 外、可表态 3 轮各 1 exact action group（2 feedback adopt+dismiss + 1 followup）、clean / none / round0 无按钮、data-kind 顺序与 data-round 集合正确、所有 summary 内无 button、旧 `dsh-adv-recent-actions` 不存在。`test/client-v010.test.mjs` 扩充初始 2 轮 4 feedback、adopt round2 后 3 feedback（dismiss 保留且 disabled / 已采纳）、dismiss round1 后 3 feedback（adopt 保留且 disabled / 已忽略）、追问仍切 chat 并预填、各阶段 summary 唯一。`test/v120-packaging.test.mjs` 版本断言 → 1.4.2。
- 验证：`npm test`（23 套件）、`npm run typecheck`、`npm run check:preset` 通过。真实 **DSH 0.4.0-alpha.1** Web UI（隔离 `DSH_HOME` + 本地 fake provider）8/8 checks PASS：同一 round summary 文本叶 1 次、旧重复块 / title 0、1 个 action group 3 个按钮且无 summary 内按钮、内层 details 折叠时 actions 仍可见（isVisible=true）、对话文本无重复 `[n]` summary 行、浅深对比扫描无 <4.5:1。截图 `docs/assets/ui-v1.4.2/after/`（collapsed / expanded × 浅深 4 张）与 `before/`（v1.4.1 重复态浅深 2 张）；报告 `docs/assets/ui-v1.4.2/verify-report.json`。
- 发布：已推送 `main` 与 tag `v1.4.2`（实现 commit `920c5dc`）；publish workflow 成功，npm `@fuyu1993/dsh-advisor-mode@1.4.2` 已成为 `latest`（registry time 2026-12-25T06:31:41.887Z）；CI 通过。

**风险 / 不做**

- 不把按钮塞进 `<summary>`（交互嵌套），用 details 内容区或同样合法的结构。
- 不改后端 `/state` 返回的 `reviews.recent` 或采纳接口。

### v1.4.3 · 对话框无障碍收尾

**目标**：用键盘和读屏的人也能知道「现在在哪个页签」以及「保存失败了」。

- [x] **UI-27** 设置 / 追问页签补齐 tab / tabpanel 语义与方向键（S）
- [x] **UI-28** 异步错误提示可被读屏播报（S）

**建议顺序**：先做 UI-27 的语义与键盘，再做 UI-28 的 alert 与回归；最后全量 Tab 走查一遍。

**本轮出口**

- [x] 两个 tab 有稳定 id、`aria-controls`，内容区是 `role="tabpanel"` 并有 `aria-labelledby`；可用 ← / → / Home / End 在可用页签间移动，未选中的 tab 不进入 Tab 序（roving tabindex）。
- [x] 不可用的「追问顾问」仍有原因（`aria-describedby`）且不会变成可聚焦的假 tab；Escape 关闭与焦点陷阱（含 summary）不回归。
- [x] 两处 `.dsh-adv-error`（追问 / 对话框）有 `role="alert"`，在保存失败或请求失败出现时会被读屏播报，不重复播报。
- [x] 补 `test/client.test.mjs` 的静态 + 行为断言（方向键、tabIndex、aria-controls、alert）；做一次 56 个 Tab 站的焦点环复查。
- [x] `npm test` 与 `npm run typecheck` 通过。

**实施记录（2026-12-25 · v1.4.3）**

- **页签语义**：新增 `DIALOG_TAB_IDS`（`dsh-adv-tab-settings` / `dsh-adv-tab-chat` / `dsh-adv-tabpanel`）；两个 tab 补 `id`、`aria-controls`、`tabIndex` 与 `onKeyDown`，三个 pane（overview / models / chat）直接复用原根节点加 `role="tabpanel"`、`id`、`aria-labelledby`，tablist 加 `aria-label`，无新增包装 DOM、无文案变化。roving：`activeDialogTab = dialogTab === "chat" && chatAvailable ? "chat" : "settings"`，仅选中可用 tab `tabIndex=0`；`ArrowLeft/ArrowRight` 循环、`Home/End` 取首尾，忽略 `defaultPrevented` / IME（含 `nativeEvent.isComposing`），切换时执行原有 `setConfirmDisable(false)` + `store.setDialogTab` 并把焦点移到目标 tab。不可用 chat 永远 `-1`，保留 `aria-disabled` / `aria-describedby`，新增 mousedown `preventDefault`；陈旧 chat 选中按 settings 渲染。窗口焦点陷阱候选过滤 `tabIndex >= 0`，`summary` 保留。
- **错误播报**：chatError 与对话框 error 两处 `.dsh-adv-error` 加 `role="alert"` + `aria-atomic="true"`，条件渲染与 `${copy.error}: ...` 文案不变，无其它 live region。`activeOpen` 变 false 时和 `dialogTab` 变更时清空 `error` / `chatError`，避免关闭重开或切回时旧 alert 再次挂载播报。
- **测试**：`test/client.test.mjs` v1.4.3 静态 + 行为块覆盖上述语义 / 键盘 / 不可用页签 / 陈旧选择 / trap 过滤 / 两处 alert 与 cleanup effect；`test/v120-packaging.test.mjs` 版本断言 → 1.4.3。`npm test` 23 套件、`npm run typecheck`、`npm run check:preset`（DSH 0.4.0-alpha.1）通过。
- **真实 UI 验证**：DSH 0.4.0-alpha.1 Web UI（隔离 `DSH_HOME` + 本地 fake provider）**40/40** 检查通过。空白态 chat 不可聚焦且 reason 可读；可用态 ←/→/Home/End 焦点与 `aria-selected` / `aria-labelledby` / pane 同步；首尾 Tab 环绕、Escape 关闭回触发胶囊、所有站焦点环可见。两处 alert 出现时各只插入一次，`aria-atomic=true`；关闭重开 / 切换页签后不重挂载，成功后移除；浅深对比扫描 0 个 <4.5:1。三视图全量 Tab 走查（设置全部 details 展开 26 / 模型选择 27 / 追问 5）**58 次停靠 / 50 个去重控件**，全部 `ring` 与 `:focus-visible` 为真（覆盖旧 56 站基线；roving 后每个视图少一个未选中 tab 站）。
- **证据**：`docs/assets/ui-v1.4.3/after/` 9 张（disabled / chat enabled × 浅深、dialog alert × 浅深、chat alert × 浅深、设置全部 details 展开 1 张）与 `docs/assets/ui-v1.4.3/verify-report.json`（40 checks，0 failed）。
- **状态**：已发布（commit `6ce66cc`，tag `v1.4.3`，npm `@fuyu1993/dsh-advisor-mode@1.4.3` 为 `latest`；publish workflow 与 CI 通过）。

**风险 / 不做**

- 不重写 ARIA 到全站；只碰这两个页签与 `.dsh-adv-error` 两处。
- 不加 `aria-live` 到会频繁变化的进度 / 计时节点上，避免读屏刷屏。

---

## 6. 跨轮工程护栏（不占 UI-ID）

- [x] **G-01 · 冻结 v1.3.4 视觉基线并每轮留「修复前 / 后」。** 现有 `docs/assets/ui-v1.3.4/` 24 张作为基线；补它缺的 800×480 和设置弹窗深色图。每轮新增 `docs/assets/ui-v1.4.x/`，逐项对比基线；有像素变化处必须在实施记录里对应到本轮 UI-ID。
- [x] **G-02 · 对比度数字要可复算。** UI-24 起把「选择器 / 颜色 token / 实际背景 / 对比度 / 主题」表写进 v1.4.0 实施记录（`docs/assets/ui-v1.4.0/contrast.md` + `contrast-audit.json`），数值由浏览器 `getComputedStyle` 实取，不只靠手算（v1.4.0 完成）。
- [x] **G-03 · 发布口径沿用第一轮。** 每个版本更新 `package.json` 版本与 README 的 v1.4.x 小节、tag 触发 publish；进度看板写完 commit；23 套件与 typecheck 通过。（v1.3.5：`package.json` 1.3.5 / README 小节 / 23 套件 + typecheck + check:preset 通过；commit `c926801`、tag `v1.3.5`、publish workflow 成功、npm 1.3.5 为 `latest`；v1.4.0：`package.json` 1.4.0 / README 小节 / 23 套件 + typecheck + check:preset 通过（DSH 0.4.0-alpha.1）；commit `2a034b9`、tag `v1.4.0`、publish workflow 成功、npm 1.4.0 为 `latest`）

## 7. 每轮统一门槛（DoR / DoD）

### DoR · 进入本轮前

- [ ] 清单项有 UI-ID、现状截图或可复现的 DOM / 计算式、代码位置、验收标准、明确不做的内容。
- [ ] 只涉及 UI（v1.4.0 的 DSH 0.4.* 适配除外：只动兼容层）；若需要改 Host / 审阅协议，移出本轮另开功能计划。
- [ ] 本轮量级 ≤ 1 个 M 或 2 个 S；没有把下一轮项提前塞入。
- [ ] 对缺失的现状截图（UI-26 的审阅历史态、UI-23 的 800×480 / 200%）先补拍。

### DoD · 宣布该版本完成前

- [ ] 本版本清单项验收全部勾选；建议清单对应的 `[ ]` 在**真正做完后**才改 `[x]` 并写版本号。
- [ ] 更新进度看板的「状态 / 开始日期 / 发布 commit」。
- [ ] `npm test`（23 个套件）与 `npm run typecheck` 通过；相关 `test/client.test.mjs` 契约已更新。
- [ ] 浅 / 深 × 1728×1020 / 1280×900 / 1024×600，外加本轮的 390×844 touch、800×480、200% 缩放截图通过。
- [ ] 状态矩阵回归：关闭、`on_demand`、`hybrid`、运行中、`no_concerns`、`advice`、`unavailable`、`cancelled`、受限路由、同模型提示。
- [ ] 没有新增未定义的 `--dsw-*` token；zh / en 文案同步；无临时 debug 样式 / 无用文件。
- [ ] 若发版：更新 `package.json` 版本与对应版本说明，按现有发布流程打 tag。

## 8. 不做 / 不做承诺

- **不改审阅协议、不新增功能、不新增依赖**；UI-25 只做展示层拆分。
- **不重排弹窗骨架、不动单滚动区与唯一主按钮**；那是第一轮已经验收过的结构。
- **不改 DSH 全局 token**；只改本插件 CSS 的用色方式。
- **不把 `v1.4.4+` 写死**，做完 v1.4.3 后回到第一轮的滚动池；新项继续从 UI-29 起编号（若本轮只用到 UI-28）。
- 旧滚动池候选中的「DSH 新 UI 表面接入」等外部条件触发前不立项。

## 9. 关系与维护

- 第二轮建议清单（UI-23 ~ UI-28，本计划配套）：[`docs/UI_UPGRADE_CHECKLIST_1.3.5.md`](./UI_UPGRADE_CHECKLIST_1.3.5.md)
- 第一轮 UI 计划：[`docs/UI_OPTIMIZATION_PLAN.md`](./UI_OPTIMIZATION_PLAN.md)
- 第一轮建议清单：[`docs/UI_OPTIMIZATION_CHECKLIST.md`](./UI_OPTIMIZATION_CHECKLIST.md)
- 原有总优化清单：[`docs/OPTIMIZATION_CHECKLIST.md`](./OPTIMIZATION_CHECKLIST.md)

完成 `v1.3.5` 与 `v1.4.0` ~ `v1.4.3` 后，按第一轮滚动规则继续；本文件不重写 v1.3.0 ~ v1.3.4 的历史记录。
