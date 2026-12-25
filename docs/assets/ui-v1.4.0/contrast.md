# v1.4.0 · UI-24 对比度审计（DSH 0.4.0-alpha.1 实测）

- 采集：2026-12-25，真实 **DSH 0.4.0-alpha.1** Web UI（隔离 `DSH_HOME`，本地 fixture provider 提供模型目录与假 SSE，无真实模型请求）
- 机器可读结果：[`contrast-audit.json`](./contrast-audit.json)（逐项 `getComputedStyle` 颜色、实际背景、比值、边界测量）
- 截图：本目录 `before/`（修复前 1280×900 浅 / 深与状态）、`after/`（修复后 6 个视口 × 浅 / 深 overview 及状态）
- 测量方法：页面内 `getComputedStyle` 读取 `color` / `backgroundColor` / `borderColor`；沿祖先链把半透明背景逐层 alpha 合成得到实际底色；按 WCAG 2.1 相对亮度 `(L1 + 0.05) / (L2 + 0.05)` 计算。
- 判定门槛：12–14px 普通文本 ≥ **4.5:1**；选中态、状态边线、focus ring 等非文字标识 ≥ **3:1**。本插件没有达到 WCAG「大号文字」定义的文本；禁用控件（`:disabled` / `aria-disabled`）按 WCAG 1.4.3 豁免，仍单独记录。

覆盖状态（真实 UI）：overview（高级折叠）、advanced 展开 + 选中「最小改动」chip、models（选中「最高」effort + 受限 badge）、追问 tab、running dock、advice dock、审阅历史 + 采纳按钮、`consult_advisor` 工具卡 running / settled / expanded（major）、校验失败（巡检间隔 0 → `.dsh-adv-error`）。
覆盖视口：1728×1020、1280×900、1024×600、800×480、640×450（200% 缩放等效）、390×844 touch @2x，各浅 / 深。

## 结论

- 相同 7 个状态（overview / advanced+chip / models / chat / running dock / advice dock / review history）的启用文本记录：修复前浅色 **74 / 227** 条 < 4.5:1（26 个 class），深色 **4 / 228** 条（3 个 class）；修复后浅色 **0 / 227**、深色 **0 / 227**。
- 修复后再加工具卡与错误态，共 245 条启用文本记录，浅 / 深均为 0 条未达 4.5:1；全局最低启用文本为浅色 **4.88:1**（`.dsh-adv-mode-card-desc`，选中卡浅蓝底）与深色 **6.09:1**（`.dsh-adv-error`）。
- 6 个视口 × 浅 / 深的 overview（`contrast-audit.json` 的 `viewportSweep`）启用文本低于 4.5:1 的计数全为 0；最低为 800×480 浅色的 **4.82:1**（`.dsh-adv-field-label`，`rgb(97, 102, 107)` on `rgb(233, 234, 236)`）。
- 修复前所有低于 4.5:1 的选择器均转绿，见下表。`contrast-audit.json` 的 `after` / `before` 保存了原始计数与最低值。
- 修复后非文字状态边界 / focus ring 均 ≥ 3:1：见「非文字状态标识」表；修复前这些状态边线多为 40–55% alpha 混 `transparent`（浅色约 1.2–2.3:1），本轮改为不透明的 `55% state + label-primary`。

### 按状态组：< 4.5:1 的启用文本记录数

| 状态组 | 浅色 修前 → 修后 | 深色 修前 → 修后 |
| --- | --- | --- |
| overview | 11 → 0 | 0 → 0 |
| advanced 展开 + 选中 chip | 12 → 0 | 1 → 0 |
| models 视图（选中 effort / 受限 badge） | 29 → 0 | 1 → 0 |
| 追问 tab | 4 → 0 | 0 → 0 |
| running dock | 0 → 0 | 0 → 0 |
| advice dock | 1 → 0 | 1 → 0 |
| 审阅历史 + 采纳按钮 | 17 → 0 | 1 → 0 |

## 修复前实测低于阈值的选择器（最低对比度）

| 选择器 / 元素 | 浅色 修前 → 修后 | 深色 修前 → 修后 |
| --- | --- | --- |
| `.dsh-adv-dock-adopt`（采纳） | 1.96 → 5.01 | 4.48 → 6.24 |
| `.dsh-adv-warn`（同模型提示） | 1.98 → 5.12 | 5.63 → 7.71 |
| `.dsh-adv-badge`（含「受限」badge） | 1.98 → 4.94 | 5.63 → 7.12 |
| `.dsh-adv-feedback-btn`（采纳） | 2.11 → 5.38 | 5.31 → 7.40 |
| `.dsh-adv-id`（shenlan / model） | 3.16 → 4.94 | 5.02 → 7.12 |
| `.dsh-adv-effort-btn[aria-pressed=true]`（最高） | 3.40 → 6.99 | 4.21 → 6.15 |
| `.dsh-adv-recent summary`（审阅历史） | 3.42 → 5.36 | 5.67 → 8.03 |
| `.dsh-adv-notify-status` | 3.42 → 5.36 | 5.67 → 8.03 |
| `.dsh-adv-hint` | 3.42 → 5.36 | 5.67 → 8.03 |
| `.dsh-adv-recent-title` | 3.42 → 5.36 | 5.67 → 8.03 |
| `.dsh-adv-chips-label` | 3.42 → 5.36 | 5.67 → 8.03 |
| `.dsh-adv-search-meta` | 3.42 → 5.36 | 5.67 → 8.03 |
| `.dsh-adv-group h3` | 3.42 → 5.36 | 5.67 → 8.03 |
| `.dsh-adv-efforts-lbl` | 3.42 → 5.36 | 5.67 → 8.03 |
| `.dsh-adv-chat-keyhint` | 3.42 → 5.36 | 5.67 → 8.03 |
| `.dsh-adv-spend-line` | 3.42 → 5.36 | 5.67 → 8.03 |
| `.dsh-adv-spend` | 3.42 → 5.36 | 5.67 → 8.03 |
| `.dsh-adv-recent-meta` | 3.42 → 5.36 | 5.67 → 8.03 |
| `.dsh-adv-recent-entry-title` | 3.42 → 5.36 | 5.67 → 8.03 |
| `.dsh-adv-chip[aria-pressed=true]`（最小改动） | 3.48 → 7.16 | 4.37 → 6.37 |
| `.dsh-adv-status-sep` | 3.71 → 5.80 | 8.54 → 12.11 |
| `.dsh-adv-status-sep-meta` | 3.71 → 5.80 | 8.54 → 12.11 |
| `.dsh-adv-tab-reason` | 3.71 → 5.80 | 8.54 → 12.11 |
| `.dsh-adv-model-row-action`（更换） | 3.71 → 5.80 | 8.54 → 12.11 |
| `.dsh-adv-scope-link`（数据范围） | 3.91 → 8.05 | 5.20 → 7.58 |
| `.dsh-adv-status-state`（已开启） | 4.23 → 8.71 | 7.83 → 11.43 |

## 修复后关键明细（getComputedStyle 实测）

| 选择器（代表文本） | 用色 | 浅色：computed color on background → 对比度 | 深色：computed color on background → 对比度 |
| --- | --- | --- | --- |
| `.dsh-adv-hint`（后台通知说明） | `label-secondary` | `rgb(97, 102, 107)` on `rgb(245, 246, 247)` → **5.36** | `rgb(207, 211, 214)` on `rgb(53, 54, 56)` → **8.03** |
| `.dsh-adv-warn`（同模型提示） | 55% warn + label-primary | `color(srgb 0.554902 0.370784 0.0607843)` on `rgb(245, 246, 247)` → **5.12** | `color(srgb 0.967843 0.781961 0.466667)` on `rgb(53, 54, 56)` → **7.71** |
| `.dsh-adv-error`（巡检间隔 0 的校验失败） | 55% error + label-primary | `color(srgb 0.53549 0.0709804 0.0780392)` on `rgb(245, 246, 247)` → **8.98** | `color(srgb 0.961373 0.635294 0.637059)` on `rgb(53, 54, 56)` → **6.09** |
| `.dsh-adv-scope-link`（数据范围） | 55% business + label-primary | `color(srgb 0.166667 0.28451 0.533137)` on `rgb(245, 246, 247)` → **8.05** | `color(srgb 0.702549 0.807843 0.992941)` on `rgb(53, 54, 56)` → **7.58** |
| `.dsh-adv-status-state`（已开启） | 55% business + label-primary | `color(srgb 0.166667 0.28451 0.533137)` on `rgb(255, 255, 255)` → **8.71** | `color(srgb 0.702549 0.807843 0.992941)` on `rgb(21, 21, 23)` → **11.43** |
| `.dsh-adv-chip[aria-pressed=true]`（最小改动） | 55% business + label-primary | `color(srgb 0.166667 0.28451 0.533137)` on `rgb(227, 233, 245)` → **7.16** | `color(srgb 0.702549 0.807843 0.992941)` on `rgb(60, 66, 76)` → **6.37** |
| `.dsh-adv-effort-btn[aria-pressed=true]`（最高） | 55% business + label-primary | `color(srgb 0.166667 0.28451 0.533137)` on `rgb(223, 231, 245)` → **6.99** | `color(srgb 0.702549 0.807843 0.992941)` on `rgb(61, 68, 80)` → **6.15** |
| `.dsh-adv-dock-adopt`（采纳） | 55% success + label-primary | `color(srgb 0.0998039 0.454902 0.239804)` on `rgb(245, 237, 223)` → **5.01** | `color(srgb 0.512745 0.866078 0.645686)` on `rgb(72, 64, 52)` → **6.24** |
| `.dsh-adv-badge[data-warn=true]`（受限） | 50% warn + label-primary | `color(srgb 0.509804 0.343137 0.0627451)` on `rgb(245, 246, 247)` → **5.85** | `color(srgb 0.968627 0.8 0.513726)` on `rgb(53, 54, 56)` → **8.02** |
| `.dsh-adv-tool-sec`（咨询问题） | `label-secondary` | `rgb(97, 102, 107)` on `rgb(245, 246, 247)` → **5.36** | `rgb(207, 211, 214)` on `rgb(53, 54, 56)` → **8.03** |
| `.dsh-adv-recent-meta`（审阅历史元信息） | `label-secondary` | `rgb(97, 102, 107)` on `rgb(245, 246, 247)` → **5.36** | `rgb(207, 211, 214)` on `rgb(53, 54, 56)` → **8.03** |
| `.dsh-adv-mode-card-desc`（选中卡说明） | `label-secondary` | `rgb(97, 102, 107)` on `rgb(231, 236, 246)` → **4.88** | `rgb(207, 211, 214)` on `rgb(59, 63, 72)` → **6.99** |
| `.dsh-adv-id`（provider / model） | `label-secondary` | `rgb(97, 102, 107)` on `rgb(232, 237, 246)` → **4.94** | `rgb(207, 211, 214)` on `rgb(58, 62, 70)` → **7.12** |
| `.dsh-adv-tab-reason`（追问 tab 原因） | `label-secondary` | `rgb(97, 102, 107)` on `rgb(255, 255, 255)` → **5.80** | `rgb(207, 211, 214)` on `rgb(21, 21, 23)` → **12.11** |


> 受限 badge 的 50% warn mix 额外实测：静止 5.85（浅）/ 8.02（深）；在键盘高亮的 `.dsh-adv-row[data-active=true]` 行（浅色底 `rgb(222, 229, 245)` / 深色底 `rgb(62, 69, 82)`）为 **5.02 / 6.39**。

## 非文字状态标识（修复后 getComputedStyle 实测）

| 主题 | 元素 / 状态 | 测量属性 | 实测值（合成后） | 对比度 |
| --- | --- | --- | --- | --- |
| 浅 | `.dsh-adv-pill[data-state=on]` 边线 | border-left-color | `55% business + label-primary` | **8.71** |
| 深 | 同上 | border-left-color | 同上 | **11.43** |
| 浅 | `.dsh-adv-mode-card[aria-checked=true]` 边线 | border-color | `state-business-primary` | **3.91** |
| 深 | 同上 | border-color | 同上 | **5.20** |
| 浅 | `.dsh-adv-statusbar[data-enabled=true] .dsh-adv-status-dot` | background-color | `state-business-primary` | **4.23** |
| 深 | 同上 | background-color | 同上 | **7.83** |
| 浅 | `.dsh-adv-switch[aria-checked=true]` 轨道 | background-color | `state-business-primary` | **4.23** |
| 深 | 同上 | background-color | 同上 | **7.83** |
| 浅 | `.dsh-adv-chip[aria-pressed=true]` 边线 | border-color | `state-business-primary` | **3.91** |
| 深 | 同上 | border-color | 同上 | **5.20** |
| 浅 | `.dsh-adv-effort-btn[aria-pressed=true]` 边线 | border-color | `state-business-primary` | **3.91** |
| 深 | 同上 | border-color | 同上 | **5.20** |
| 浅 | `.dsh-adv-badge[data-warn=true]` 边线（受限） | border-color | `55% warn + label-primary` | **5.12** |
| 深 | 同上 | border-color | 同上 | **7.71** |
| 浅 | `.dsh-adv-dock[data-state=advice]` 边线 | border-color | `55% warn + label-primary` | **5.54** |
| 深 | 同上 | border-color | 同上 | **11.63** |
| 浅 | `.dsh-adv-dock-adopt` 边线 | border-color | `55% success + label-primary` | **5.01** |
| 深 | 同上 | border-color | 同上 | **6.24** |
| 浅 | `.dsh-adv-dock-icon`（advice） | color | `55% warn + label-primary` | **4.76** |
| 深 | 同上 | color | 同上 | **6.51** |
| 浅 | `.dsh-adv-status-model:focus-visible` | outline-color（2px） | `state-business-primary` | **4.23** |
| 深 | 同上 | outline-color（2px） | 同上 | **7.83** |

说明：工具卡 `.dsh-adv-tool[data-state=*]` 的 2px 左侧语义条与 `.dsh-adv-tool-badge` 的 1px 状态边线同一批改为 `55% state + label-primary`，由 `test/client.test.mjs` 的 UI-24 契约与同一色值计算覆盖；`contrast-audit.json` 的 `borders` / `dockBorders` 保存了其余边界的实测（工具卡展开态只跑了文本扫描）。修复前这些边线用透明度混合，浅色多处只有约 1.2–2.3:1。

## 未修项与豁免

- **`aria-disabled` 的「追问顾问」tab** 保留 `label-tertiary`：浅色 3.71:1、深色 8.54:1（只有浅色低于 4.5）。它属于 WCAG 1.4.3 的 inactive UI components 豁免，保留禁用状态的可辨性。期限：不修（每个主题都保留禁用态语义），纳入滚动池的 forced-colors 复查时再复核。
- **中性容器边框**（`--dsw-alias-border-l2`，如 `.dsh-adv-guidelines-area` 浅色 1.25:1）是 DSH 全局 token 的 hairline，不承载选中 / 状态语义，且本轮明确「不改 DSH 全局 token、不改背景色」。不把全局状态色改成深色。期限：滚动池「高对比度 / forced-colors 模式」，未排期。
- 本轮不修改布局、字号、间距、弹窗结构或 DSH 主题 token；截图里可见的差异只来自上述文字 / 状态边线颜色。
