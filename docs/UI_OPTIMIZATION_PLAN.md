# @fuyu1993/dsh-advisor-mode · 1.3.* UI 优化计划清单

> 规划基线：`v1.2.2`（`d2c84de`，2026-12-17）  
> 计划区间：**`v1.3.0` 开线，`v1.3.*` 持续迭代**（完成首批五个版本后继续滚动巡检，不预设封版）  
> 输入清单：[UI 美化优化建议清单](./UI_OPTIMIZATION_CHECKLIST.md)（22 条，UI-01 ~ UI-22）  
> 视觉基线：[顾问设置弹窗标注图](./assets/advisor-ui-review.png)  
> 状态：**v1.3.0 已发布（2026-12-17，`@fuyu1993/dsh-advisor-mode@1.3.0`，commit `48426cc`，tag `v1.3.0`）；v1.3.1 已发布（2026-12-18，`@fuyu1993/dsh-advisor-mode@1.3.1`，commit `53e88a9`，tag `v1.3.1`）；v1.3.2 已发布（2026-12-18，`@fuyu1993/dsh-advisor-mode@1.3.2`，commit `794adda`，tag `v1.3.2`）；v1.3.3 已发布（2026-12-18，`@fuyu1993/dsh-advisor-mode@1.3.3`，commit `87a3e76`，tag `v1.3.3`）；v1.3.4 已发布（2026-12-18，`@fuyu1993/dsh-advisor-mode@1.3.4`，commit `b40e880`，tag `v1.3.4`）**。本文件只负责版本归属与把关；每条的现状、改法与验收见建议清单。版本号是排期标识，实际以 `package.json` 与 git tag 为准。  
> 范围：仅 UI 结构、视觉与交互微调；不改审阅协议、不改变顾问调用逻辑、不新增功能。主要改 `client.js` 与 `test/client.test.mjs`，不动 `core.js` / `runner.js` / `prompts.js` 等后端模块。

## 1. 迭代原则

- **一个 patch 一个主题。** 每个 `1.3.x` 只做一组相关的 UI 改进，建议不超过 2 个 M + 4 个 S（S/M/L 见建议清单）。做不完就顺延，不往同一次发布里硬塞。
- **1.3.0 先修骨架。** 信息架构、滚动模型、主操作在 `v1.3.0` 一次到位；之后只在这套骨架上增量打磨，不再反复改布局结构。
- **门槛驱动，不押日期。** 上一轮的出口条件全部满足才开下一轮；未达成时顺延版本号，不把半成品并进发布。
- **持续迭代，滚动巡检。** `v1.3.0 → v1.3.4` 消化完 22 条建议后，`v1.3.5+` 不封版：每次从滚动池认领一个最小主题，新项从 `UI-23` 开始编号。
- **一个版本可独立回滚。** UI 重构不与功能性改动混在同一个 patch；发现回归时能单独撤回，不牵动 Host 路由与审阅逻辑。
- **先结构、后颜色。** P0 没落地前不先做 P2 换色；否则只是把密集的界面换个颜色，层级仍然是乱的。
- **版本号怎么用。** `v1.3.0` 承载首轮结构改造；`v1.3.1` 起是同一 UI 线上的增量补丁，逐个小步交付；只有出现新的功能 / 协议行为或上游兼容基线变化时才考虑新的 minor（第二轮 `v1.4.0` 即由 DSH 0.4.* 适配触发）；其余 UI 增量继续按 patch 走。

## 2. 版本总览

| 版本 | 主题 | 清单项 | 主要结果 | 出口一句话 |
| --- | --- | --- | --- | --- |
| **v1.3.0** | 弹窗骨架重排 | UI-01 ~ UI-07、UI-15 | 首屏聚焦 3–5 个决策；单滚动区；单一主操作；作用域不打架 | P0 验收全部满足 + 浅/深色截图 + 测试通过 |
| **v1.3.1** | 视觉尺度与设置区 | UI-08、UI-09、UI-10、UI-14、UI-16 | 字号/圆角/按钮刻度统一；介入方式卡片化；头部与通知降噪 | 信息文字 ≥12px，按钮仅四种变体，设置区一眼能懂 |
| **v1.3.2** | 模型选择体验 | UI-11、UI-12、UI-13 | 模型行降噪、强度标签中文化、搜索与分组更可用 | 常规模型行 ≤2 个徽标；中文无原始英文强度值；键盘路径不回归 |
| **v1.3.3** | 运行态表面 | UI-17、UI-18、UI-19 | 胶囊状态统一；立即审阅独立；dock 两行语义化 | 状态靠文字 + 图标 + 颜色；窄窗不截断；取消按钮始终可见 |
| **v1.3.4** | 工具卡、追问与无障碍 | UI-20、UI-21、UI-22 | 顾问建议更有辨识度；全量焦点/命中区/动效；修复 IME 误发送 | Tab 走查无遗漏；reduced-motion 生效；IME 选词不误发 |
| **v1.3.5+** | 持续迭代 · 滚动巡检 | 新项 UI-23 起 | 每次补一个最小可验收 UI 主题 | 滚动池有准入、有验收、有截图；不封版 |

> 22 条建议全部有且只有一个版本归属。UI-15 在建议清单里是 P1，但它与 v1.3.0 的主按钮 / 警告色修复强耦合，因此提前到 v1.3.0。
>
> 若某轮超出工作量，**保持主题顺序、顺延版本号**；不重排 22 条的归属，也不把后一轮的项提前混进当前版本。

## 3. 进度看板（实施时更新）

| 版本 | 状态 | 开始日期 | 发布 commit / 备注 |
| --- | --- | --- | --- |
| v1.3.0 | 已发布 | 2026-12-17 | commit `48426cc` · tag `v1.3.0` · npm `@fuyu1993/dsh-advisor-mode@1.3.0`（tag 触发 publish workflow 成功）· 截图 `docs/assets/ui-v1.3.0/` |
| v1.3.1 | 已发布 | 2026-12-17 | commit `53e88a9` · tag `v1.3.1` · npm `@fuyu1993/dsh-advisor-mode@1.3.1`（tag 触发 publish workflow 成功）· 截图 `docs/assets/ui-v1.3.1/` |
| v1.3.2 | 已发布 | 2026-12-18 | commit `794adda` · tag `v1.3.2` · npm `@fuyu1993/dsh-advisor-mode@1.3.2`（tag 触发 publish workflow 成功）· 截图 `docs/assets/ui-v1.3.2/` |
| v1.3.3 | 已发布 | 2026-12-18 | commit `87a3e76` · tag `v1.3.3` · npm `@fuyu1993/dsh-advisor-mode@1.3.3`（tag 触发 publish workflow 成功）· 截图 `docs/assets/ui-v1.3.3/` |
| v1.3.4 | 已发布 | 2026-12-18 | commit `b40e880` · tag `v1.3.4` · npm `@fuyu1993/dsh-advisor-mode@1.3.4`（tag 触发 publish workflow 成功，CI 通过）· 截图 `docs/assets/ui-v1.3.4/` |
| v1.3.5+ | 滚动 | — | 不封版，按下面的滚动池机制持续安排 |

---

## 4. 版本明细

### v1.3.0 · 弹窗骨架重排

**目标**：把「顾问设置」从一页全量配置变成能呼吸的设置页：打开就知道当前状态，首屏能完成启用 / 换模型 / 改介入方式。

- [x] **UI-01** 拆分设置弹窗的信息架构（模型选择独立；高级与历史折叠）
- [x] **UI-02** 去掉三层嵌套滚动（全弹窗只保留一个正文滚动区）
- [x] **UI-03** 顶部状态摘要 + 显式启用开关
- [x] **UI-04** 让「启用顾问」成为真主按钮，补齐 `.dsh-adv-primary`
- [x] **UI-05** 底部只留「完成」，收起次要操作
- [x] **UI-06** 合并作用域说法，消除重复与冲突
- [x] **UI-07** 不可用的「追问顾问」标签给出原因或隐藏
- [x] **UI-15** 修掉不存在的警告色 token（`state-warn-primary`），圆角复用 DSH `--dsw-radius-*`

**建议顺序**

1. UI-01 → UI-02：先定骨架和唯一滚动模型，避免后面的样式返工。
2. UI-03 → UI-04 → UI-05：状态条、主操作、footer 收口。
3. UI-06 → UI-07：作用域文案与禁用态。
4. UI-15：随主按钮配色一起收尾，补静态断言。

**本轮出口（与各条验收叠加）**

- [x] 打开弹窗不滚动即可看到“状态 / 启用 / 模型 / 介入方式”；首屏主要决策不超过 5 个。
- [x] 同一时刻弹窗内只有 1 个可滚动正文容器；1728×1020 与 1280×900 截图没有半截标题。
- [x] 每个视图仅 1 个 primary 按钮；`.dsh-adv-primary` 有真实 CSS 规则；关闭态「启用」不再被淡化。
- [x] 同一屏只出现一种作用域描述；没有“仅应用当前对话”与“同时设为默认”的并列。
- [x] 源码里 `--dsw-alias-state-warning-primary` 为 0 处。
- [x] 保留 v1.2.2「模型列表可见」的断言；`npm test` 与 `npm run typecheck` 通过；浅色 / 深色各有一张改后截图。

**风险与注意事项**

- v1.2.2 的测试对弹窗高度、列表高度、滚动结构有 CSS 断言；本轮的 UI-01/02 需要同步更新契约测试，不能把模型列表再次挤没。
- UI-01 改 DOM 层级时同步复核焦点陷阱（Tab 环）、Esc 关闭与打开时的初始焦点。
- 本轮不要顺带改模型选择 / 启用语义；只重排与收口。


**实施记录（2026-12-17 · v1.3.0）**

- 代码：`client.js` 仅改 Web UI（新增 store 级 `dialogView`；CSS token 修复与单滚动骨架；无后端 / 协议改动）。
- 测试：`test/client.test.mjs` 更新 v1.2.2 CSS 契约并新增 v1.3.0 行为断言；`client-v100` / `host-decouple` 同步新 DOM（`client-v010` 无需改动、原样通过）；`test/v120-packaging.test.mjs` 版本断言更新为 `1.3.0`。
- 验证：`npm test`（23 个套件）、`npm run typecheck`、`npm run check:preset` 全通过；DSH 0.3.0-rc.3 真实 Web UI（临时 `DSH_HOME` + Playwright）在 1728×1020 / 1280×900 / 1024×600 浅色与深色下实拍，见 `docs/assets/ui-v1.3.0/`。实测首屏无滚动条、单一正文滚动容器、单一 primary（关闭态=启用，开启态=完成，关闭态模型页同样仅启用 CTA 一个 primary）、状态条单行、1024×600 下首屏字段完整可见；模型页在 3 个示例模型的完整目录下验证了模型行 / 徽标 / 推理强度按钮 / 选中态与单滚动区；Tab 焦点陷阱 25 次不逃逸、Shift+Tab 自对话框根正常环绕、视图切换焦点落位正确、Esc 关闭并可重新打开。
- 发布：`package.json` → `1.3.0`；提交 `48426cc` 并推送 `main` / tag `v1.3.0`；GitHub Actions `publish` 由 tag 触发成功，npm `@fuyu1993/dsh-advisor-mode@1.3.0` 已成为 `latest`。

### v1.3.1 · 视觉尺度与设置区

**目标**：让基础控件看起来像同一套设计系统，并把设置区从“文字按钮堆”变成可读的选项。

- [x] **UI-08** 统一字号、行高与间距刻度（信息文字不低于 12px）
- [x] **UI-09** 圆角与按钮规格收敛（`--dsw-radius-*`；primary / secondary / ghost / icon）
- [x] **UI-10** 介入方式改三张说明卡；巡检间隔改 stepper
- [x] **UI-14** 缩短头部说明，全文收进「数据范围」
- [x] **UI-16** 通知 checkbox → switch，附独立状态

**建议顺序**：UI-08 + UI-09 → UI-10 → UI-14 → UI-16。

**本轮出口**

- [x] CSS 字号收敛到 4 档，信息文字无 10–11px；正文 13px、行高 1.5。
- [x] 圆角/按钮变体符合约定清单；区间输入不再带内联宽高样式。
- [x] 三种介入方式的解释在卡片内可读，不再依赖下方一行 11px 小字。
- [x] 头部默认说明 1440 宽度下一行，完整告知可从「数据范围」打开；受限提示仍直接可见。
- [x] zh / en 两份文案键同步；通知 switch 的键盘切换正常。

**实施记录（2026-12-17 · v1.3.1）**

- 代码：`client.js` 仅改 Web UI——字号收敛 4 档（12 / 13 / 14 / 20），正文 13px / 行高 1.5，间距 4px 栅格；圆角仅 `--dsw-radius-sm/md/lg` + 999px；按钮四变体 `.dsh-adv-btn`（secondary 默认 32px）/ `.dsh-adv-primary` / `.dsh-adv-ghost` / `.dsh-adv-icon`（32px），加尺寸 `.dsh-adv-btn-sm` / `.dsh-adv-icon-sm`（28px），旧 `.dsh-adv-seg-*` / `.dsh-adv-int-btn` / `.dsh-adv-action-btn` 独立外观样式移除（UI-08 / UI-09）。UI-10：三张 `role="radio"` 介入方式说明卡（标题 + 说明 + 选中圆点）；间隔改「每 [−] [n] [+] 步」stepper，− / + 立即保存，Enter / 失焦保存，Esc 还原草稿，无内联样式、无「应用」按钮，`on_demand` 时隐藏。UI-14：弹窗宽 540 → 600px，头部短说明一行 + 「数据范围」`details` 展开完整 `copy.detail`，受限提示置于 header（chat 页签仅保留 `chatRestrictedHint`）。UI-16：后台通知改同款 switch（`button role="switch"`，`label htmlFor` 可点，独立状态文案，`denied` / `unsupported` 禁用）。
- 测试：`test/client.test.mjs` 新增 v1.3.1 行为与静态契约（4 档字号、间距 4 网格、圆角白名单、按钮变体 / 尺寸、三卡片、stepper、数据范围、通知 switch / 开关切换）；`client-v010` 同步通知 switch 断言；`client-v100` 增加受限提示位于 header 的断言；`host-decouple` 增加有状态交互测试（模式卡片单选、清空草稿不回弹、Escape 还原草稿、失焦保存）；23 个套件数量不变。
- 验证：`npm test`（23 套件）、`npm run typecheck`、`npm run check:preset` 通过；DSH 0.3.0-rc.3 真实 Web UI（临时 `DSH_HOME` + Playwright）实拍浅 / 深色 1728×1020 / 1280×900 / 1024×600 + 1440×900、数据范围展开、高级与历史展开、模型页；1440 宽头部说明单行（summary 高 19.5px / 行高 19.5px）；模式卡片切换、stepper（Enter / 失焦 / +−）与通知（label 点击 + Space 键盘）实测通过；1728 / 1280 首屏 body 502 / 502 无滚动；1024×600 单 `.dsh-adv-body` 滚动（270 / 384）；每屏唯一 primary「完成」。截图见 `docs/assets/ui-v1.3.1/`。
- 发布：`package.json` → `1.3.1`；提交 `53e88a9` 并推送 `main` / tag `v1.3.1`；GitHub Actions `publish` 由 tag 触发成功，npm `@fuyu1993/dsh-advisor-mode@1.3.1` 已成为 `latest`。

### v1.3.2 · 模型选择体验

**目标**：模型列表只保留决策所需信息；中文用户的推理强度标签不再露出原始英文值。

- [x] **UI-11** 模型行降噪，选中态更明确
- [x] **UI-12** 把推理强度标签中文化
- [x] **UI-13** 搜索框与分组标题补 affordance / sticky

**建议顺序**：UI-12（先有统一文案）→ UI-11（行结构）→ UI-13（搜索/分组）。

**本轮出口**

- [x] 常规模型行不再同时出现 `1M` 与 `大窗口·高用量`；选中态在色觉受限时仍可辨认。
- [x] 中文界面无 `off / low / high / max` 原样显示；英文界面保持原样。
- [x] 搜索框有图标 / 清除 / 结果数；分组标题滚动时吸顶；↑↓ / Enter 选择不回归。
- [x] 搜索为空时按 Esc 先清空，再按一次才关弹窗。

**实施记录（2026-12-18 · v1.3.2）**

- 代码：`client.js` 仅改 Web UI。UI-12：新增 `formatEffort` 统一映射（zh：`off`→关闭、`none`→关闭、`minimal`→最低、`low`→低、`medium`→中、`high`→高、`xhigh`→极高、`max`→最高；en 同键 identity 保持原值；未知值原样回退），复用于选中模型的 effort 按钮、header/hero 胶囊正文与 title、composer 模型菜单值；提交/比较仍用 raw 值（按钮保留 `data-effort` 原值）。UI-11：模型行改 13px/600 名称 + 12px 弱色 `provider / model` 副行；`1M` / `128K` 等上下文徽标只保留 1 个（≥500_000 时该徽标 `title` 附「大窗口·高用量」、`role="img"` + `aria-label="1M · 大窗口·高用量"`，不再另渲染一个「大窗口·高用量」徽标）；视觉能力改为眼睛 SVG 图标 `.dsh-adv-vision-mark`（`role="img"`、`aria-label` / `title`「视觉」，不再文字徽标）；受限保留琥珀色 `.dsh-adv-badge[data-warn]`；选中行 `aria-current="true"` 加 2px 左侧强调条（`box-shadow: inset 2px 0 0 0`）+ 实心 radio 圆点（未选中空心圆），不再用右侧 ✓；行内 gap / 换行防溢出。UI-13：搜索框内左侧搜索放大镜图标 + 非空查询时右侧清除按钮（`.dsh-adv-search-clear`，`aria-label` / `title`「清除搜索」）+ 结果计数状态行（`.dsh-adv-search-meta`，`role="status"`，`N 个模型 · M 个提供方`，按当前过滤结果计数，中英同步 `modelCount`）；隐藏 WebKit 原生搜索取消按钮避免与自定义清除双 ×；`.dsh-adv-search-wrap` `position:sticky; top:0; z-index:2` + 背景 / 下边框，`.dsh-adv-group h3` `position:sticky; top:var(--dsh-adv-sticky-top,81px)`（effect 测量 search-wrap 实际高度写入 CSS 变量，含计数行；实测 81px）+ 背景；无结果 / 空目录显示 `.dsh-adv-empty` 轻图标；保留 ↑↓ / Enter 选择；Esc 在输入框内先清空搜索（`stopPropagation` + `preventDefault`，不进 window 关闭逻辑），window keydown 在 models 视图且 query 非空时也先清空（`queryRef` / `dialogViewRef`），第二次 Esc 才关弹窗；IME 合成期间（`isComposing` / `nativeEvent.isComposing` / `keyCode 229`）不把 Escape / 方向键 / Enter 当搜索操作（也不让合成 Esc 冒泡关弹窗）。
- 测试：`test/client.test.mjs` 新增 v1.3.2 行为 + 静态契约（丰富 mock 目录：2 providers / 3 models，含 1M + vision、128K、restricted；单个上下文徽标 + title / aria-label；视觉图标；受限徽标保留；radio 选中；effort 中文按钮 低 / 高 / 默认 + raw `data-effort` + `aria-pressed`；英文界面保留 raw 值；未知 effort `turbo` 原样回退；搜索图标 / 计数 / 清除；sticky / inset accent CSS 契约；旧 `.dsh-adv-check{` 移除）。`test/host-decouple.test.mjs` 新增有状态交互：查询 `zzz` → 0 模型 + 无结果提示 + 清除按钮出现；Esc1 清空不关弹窗（`preventDefault` / `stopPropagation` 为 true、`store.getDialog().open` 仍 true）；空查询 Esc 不被吞；ArrowDown 高亮 `data-active`；Enter 选中并 `POST /select`。共 23 套件不变。
- 验证：`npm test`（23 套件）、`npm run typecheck`、`npm run check:preset` 通过；DSH 0.3.0-rc.3 真实 Web UI（临时 `DSH_HOME`，丰富 demo 目录：2 provider / 11 模型 = 深蓝云 DeepBlue 7 + 星云实验室 Nebula Lab 4，含多个 1M / 视觉 / 多样 efforts）实拍 `docs/assets/ui-v1.3.2/`：overview light / dark 1728×1020 / 1280×900 / 1024×600、models light / dark 1280×900、search 过滤（`minimax`→「1 个模型 · 1 个提供方」+ 清除按钮）、无结果（`zzz`→「0 个模型 · 0 个提供方」+ 空图标）、1024×600 sticky 滚动态 light / dark。实测：初始计数「11 个模型 · 2 个提供方」；清除按钮点击后输入框清空、计数恢复 11/2 且焦点回输入框；Esc 第一次清空（弹窗仍开）第二次关闭；焦点不在输入框时 Esc 也先清空 query；ArrowDown×2 高亮 idx2，Enter 选中 Qwen3 Coder Fast 且状态条更新；恢复 DeepSeek V4.1 Flash + 最高 effort 后胶囊正文 `顾问 · DeepSeek V4.1 Flash (最高)`、title 同步中文映射；effort 按钮显示 关闭 / 低 / 高 / 最高 / 默认 且 raw `data-effort` 仍为 off / low / high / max；选中行 `box-shadow` 为 `rgb(65,118,230) 2px 0 0 0 inset`；每行 badges 只有 1 个「1M」（受限行额外保留受限徽标），无「大窗口·高用量」文字节点，视觉为 `role="img"` `aria-label="视觉"` 的图标；行横向溢出 0（含 row-top）；sticky 实测 bodyTop 236、searchWrap bottom 317、滚动 260 后「深蓝云 DEEPBLUE」h3 top=317 且 position sticky；滚动时搜索栏 top=bodyTop；1024×600 仍只有一个 `.dsh-adv-body` 滚动（overview 270/384），每屏唯一 primary「完成」；无页面错误。
- 发布：`package.json` → `1.3.2`；提交 `794adda` 并推送 `main` / tag `v1.3.2`；GitHub Actions `publish` 由 tag 触发成功，npm `@fuyu1993/dsh-advisor-mode@1.3.2` 已成为 `latest`。

### v1.3.3 · 运行态表面

**目标**：把 hero / header 胶囊、立即审阅、运行 dock 变成一套一致的状态语言。

- [x] **UI-17** 胶囊的关闭 / 开启 / 运行三态统一
- [x] **UI-18** 「立即审阅」与设置胶囊区分主次
- [x] **UI-19** 运行中 dock 改两行，状态不只换边框色

**建议顺序**：UI-17 → UI-18 → UI-19。

**本轮出口**

- [x] 三种胶囊状态在 100% 缩放下可区分，并同时有文字 + 图标 + 颜色编码；暗色主题对比度达标。
- [x] header 里「设置」与「立即审阅」不再同款同权；「立即审阅」保留可访问名称与 tooltip。
- [x] 运行中 dock 是主句 + 次行，1280 / 1024 宽度下不截断关键信息，取消按钮始终可见。
- [x] `no_concerns` / `unavailable` / `cancelled` / `advice` 四种结束态可区分；`role="status"` 和 TTL 自动消失逻辑保持不变。

**实施记录（2026-12-18 · v1.3.3）**

- 代码：`client.js` 仅改 Web UI。UI-17：`AdvisorPill` 改由 `data-state`（off / on / running）驱动（保留 `data-empty` / `data-disabled` / `data-running`，新增 `data-placement`）：关闭 = 透明中性 ghost + `PowerGlyph` + label-secondary（移除虚线）；开启 = 12% business 浅蓝底 + 35% 蓝边 + `color-mix(business 55%, label-primary)` 蓝字 + `AdvisorGlyph`；运行中 = `color-mix(business 88%, label-primary)` 蓝实底 + `label-primary-foreground` 文字 + `SpinnerGlyph`（替换脉冲点），模式标签在 running 时隐藏；受限 / 定期 / 混合保持 `.dsh-adv-pill-tag` 小徽标（受限 `data-warn`）；末尾加 `ChevronRight.dsh-adv-pill-chev`。hero 与 header 同组件同外观；header 按 DSH `titleRow` 容器（inline-size）自适应：`max-width:200px;max-width:min(200px,30cqw)`，`@container (max-width:620px)` 隐藏非安全模式标签，`pill-name` 加 `min-width:0`。计时 span 与 ≥15s 的 waited 计时 span 都加 `aria-hidden`，避免读屏每秒播报；`.dsh-adv-pill>svg` 设 `flex:none` 防图标收缩。UI-18：`AdvisorReviewButton` 改 `.dsh-adv-btn.dsh-adv-ghost.dsh-adv-icon.dsh-adv-review-now`（32px），`ReviewNowGlyph`，保留 `aria-label="立即审阅"` 与 `title=reviewNowHint`，busy 时 `disabled` + `aria-busy="true"` + `SpinnerGlyph`；仍居 header actions `children[1]`，不再带 `.dsh-adv-pill`。UI-19：`AdvisorLiveDock` 统一两行框架 `.dsh-adv-dock-icon` + `.dsh-adv-dock-main`（`.dsh-adv-dock-title` 13px/600 + 可选 `.dsh-adv-dock-meta` 12px；`role=status` + `data-state`）；running 第一行主句 + 计时（aria-hidden），第二行模型 · 备用路由（去掉前导 ` · `）· 受限 · 阶段/字数（`formatLiveProgress`）· 已等待（≥15s）· 打断提示（≥35s），取消按钮（`dsh-adv-dock-cancel`，直接文本节点，`.dsh-adv-btn` 提供 `flex:none`）始终渲染；缺 `startedAt`/progress 不产生 `0s` / NaN / 悬空分隔符。结束态：`no_concerns`（`SuccessGlyph` + 10% success 底）、`unavailable`（`AlertGlyph` + 8% error 底）、`cancelled`（`NeutralGlyph` + label-secondary 标题）、`advice`（`SparkGlyph` + 10% warn 底）、`blocker`（`AlertGlyph` + 9% error 底 + `[阻断]` 前缀）均带 `data-state`；标题保持 `label-primary`、图标 `color-mix(状态色 55%, label-primary)`；`dsh-adv-dock-adopt/dismiss/ask/close` 保留；`.dsh-adv-dot` / pulse 保留给进行中工具卡（UI-20）；TTL 与 dismiss 逻辑未改。`trust.test.mjs` 受限运行态表达式同步。
- 测试：`test/client.test.mjs` 新增 v1.3.3 行为 + 静态契约：三态 `data-state` / 图标 / 标签 / chevron / hero↔header 形状一致；review 图标按钮 aria-label + title + ReviewNowGlyph，不再含 pill；running dock 两行（12s 主句、模型/备用/受限/生成中 120字、取消、无 dot）、waited 40s + 超时提示、缺 startedAt/progress 无 NaN/0s/悬空分隔符、英文运行态、结束态（第10步/无 step、advice 动作、blocker、minor 静默、TTL 过期）以及新 CSS 契约（on/running 混色、无 button-primary-fill、无 dashed、spinner 动画 + reduced-motion、无 `.dsh-adv-dock-text{`、两行 stack、语义规则、label-primary 标题、取消按钮复用 `.dsh-adv-btn` 的 flex:none、header 容器自适应与 tag 隐藏、elapsed aria-hidden）。`test/host-decouple.test.mjs` 新增有状态迁移：同一 session on → running（review 隐藏）→ no_concerns（review 回归）+ review 点击后 busy（aria-busy=true / disabled）→ idle。`test/trust.test.mjs` 旧正则同步；`test/v120-packaging.test.mjs` 版本断言 1.3.3。23 套件不变。
- 验证：`npm test`（23 套件）、`npm run typecheck`、`npm run check:preset` 通过；DSH 0.3.0-rc.4 真实 Web UI（临时 `DSH_HOME`，本地假 OpenAI SSE 端点，真实 `dsh --profile web` + 真实点击「立即审阅」/「取消咨询」/ host `/api/advisor-mode/*`）：状态探针在 1280×900 与 1024×600 各 29/29 PASS（zh-CN 全场景 + en-US 冒烟），每个视口 25 态 × 浅/深色 = 50 张截图；覆盖 pill off/on/running（hero + header）、running thinking/writing、已等待 15s、打断提示 35s、fallback+restricted、restricted-only、advice、blocker、no_concerns、unavailable、cancelled 与英文界面。1280 运行 dock：314×60（writing）/ 391×60（waited）/ 645×60（interrupt）；结束态 advice 648×60、blocker 612×60、no_concerns 259×46、unavailable 720×78、cancelled 207×46；1024 运行 dock 314×60 / 391×60 / 645×60，结束态 advice 648×60、blocker 612×60、unavailable 705×78，均 clientWidth == scrollWidth，取消按钮 66×28 可见。真实 UI 计算式对比度：running 胶囊 5.09 / 9.0、on 胶囊 7.57 / 9.4、模式标签 7.03 / 7.54（浅 / 深）；dock 标题 15.11–17.46 / 9.72–11.57、次行 4.64–5.36 / 6.74–8.03、图标 4.8–8.1 / 5.53–7.59。宽度：header 胶囊 1280 为 200px 上限；1024 默认容器 696 → 200px 且与标题/按钮不重叠（cluster 616、crumbs 130）；1024 侧栏 420 → titleRow 556 → 胶囊 167px（30cqw）+ 非安全标签 `display:none`，cluster 476、crumbs 130、review 32×32 仍在 cluster 内；600 宽 → 胶囊 157px、标签隐藏。无页面错误。精选 34 张截图入 `docs/assets/ui-v1.3.3/`（pill off/on/running、running waited / 1024、结束态浅/深、header 宽度检查、en running、dock 输入区位置 7 张 dock-input-*）。
- 发布：`package.json` → `1.3.3`；提交 `87a3e76` 并推送 `main` / tag `v1.3.3`；GitHub Actions `publish` 由 tag 触发成功，npm `@fuyu1993/dsh-advisor-mode@1.3.3` 已成为 `latest`。
- 追加调整（用户要求，2026-12-18，版本固定 1.3.3 不升版）：把「运行 / 结束态 dock」小浮窗从底部 footer 行的 `conversation.composer.dock` 改挂到 `conversation.input.dock`（与 GoalBar / Todo 同一输入区 dock 列表），渲染在**输入卡片正上方中央**（composerStack 的 6px gap）；不再用 portal / fixed。CSS：`.dsh-adv-dock{display:flex;...;box-sizing:border-box;width:max-content;max-width:min(720px,calc(100% - 32px));margin:0 auto;...}`（去掉 margin-bottom）。实测：1280 dock 620–933 中心 776.5（= 输入卡片中心），顶 705，卡片顶 769.5 → gap 6；1024 中心 648.5（dock 492–805）；1024 侧栏 420 → 中心 718.5（dock 552–885）；advice 648×60 / blocker 612×60；unavailable 1280 为 720×78、1024 为 705×78（composerStack 737 → 上限 705）；overflowX 0、inInputDock=true、position static。槽位顺序：todo(0) / goal(10) / queue(20) / advisor(30) → 最靠近输入框。`test/*.mjs` 中槽位名改为 conversation.input.dock（client.test / client-v010 / client-v100 / host-decouple）并加静态契约（width/max-width/margin auto/box-sizing、不再注入 composer.dock）。截图 7 张 `dock-input-*.png`（共 34 张）。


### v1.3.4 · 工具卡、追问与无障碍

**目标**：补齐运行中产生的卡片与追问面板的观感，并把无障碍检查做成全量收口。

- [x] **UI-20** 工具卡片与追问面板的“建议感” · v1.3.4
- [x] **UI-21** 统一 focus-visible、命中区与 reduced-motion · v1.3.4
- [x] **UI-22** 修复中文输入法下 Enter 误发送 · v1.3.4

**建议顺序**：UI-20 → UI-21 → UI-22。

**本轮出口**

- [x] 不展开也能分清顾问建议卡与普通工具调用；运行 / 完成态一眼区分。
- [x] Tab 走查弹窗与追问面板，每个可交互控件都有可见焦点环；常规按钮命中高度 ≥32px。
- [x] 加 `prefers-reduced-motion` 适配；搜索框、数字输入、规则 textarea 有 `aria-label`。
- [x] 中文输入法组合态按 Enter 不发送；Shift+Enter 仍换行。
- [x] 无障碍修复覆盖前四轮新增 / 改动的所有控件，不只是本轮新控件。

**实施记录（2026-12-18 · v1.3.4）**

- 代码：`client.js` 仅改 Web UI。UI-20：`.dsh-adv-tool` 加 `data-state`（running / blocker / major / minor / none / unavailable / cancelled / interrupted / done）与 2px 左侧语义色条；头部加 `.dsh-adv-tool-badge` 结论徽标——严重度优先取 `state.reviews.recent` 同轮次记录（`noConcerns` → `none`），缺失时回退工具结果首行的 `BLOCKER|MAJOR|MINOR|NONE`，headerLabel 去掉重复 grade；新增 zh / en keys `toolBadgeRunning / toolBadgeDone / toolBadgeNone / toolBadgeUnavailable / toolBadgeCancelled / toolBadgeInterrupted / toolLoading`。运行态替换脉冲点为 `SpinnerGlyph` + 「审阅中」徽标 + 可见加载文案（`role=status`）+ 3 行 `aria-hidden` 骨架，根加 `aria-busy`；完成态动作（采纳 / 忽略 / 追问）移出 `.dsh-adv-tool-body`，不展开也能操作，running 与 errored 无动作。追问面板：user 气泡 12% business 叠 `bg-base`、assistant 保持 `bg-module-platform` 灰卡片，均 `--dsw-radius-md`（12px）/角色 12px 600；textarea `rows=2` + `aria-label=chatInputLabel`，`fitChatTextarea` 在 ref 与每次编辑时夹取 56–120px（2–5 行，`resize:none`）；footer 常显 `chatKeyHint`，清空加 `dsh-adv-ghost`、发送仍唯一 `dsh-adv-primary`；规则 / 需求 textarea 补 `aria-label`（`guidelinesLabel` / `requirementsLabel`）。新增 keys `chatInputLabel / chatKeyHint`。UI-21：补 `.dsh-adv-menu-cell`、`.dsh-adv-recent summary`（含条目 / 需求）、checkbox 的 2px focus-visible 环；弹窗 Tab 焦点陷阱 selector 加入 `summary`。紧凑按钮 / 图标、pill、间隔输入、状态栏模型、switch（44×32）、scope / advanced / recent summary、checklabel / switch-label 全部 ≥32px；checkbox 使用 `.dsh-adv-checkbox` 包裹：透明 32×32 input + 16px `.dsh-adv-checkbox-mark`，勾选 / 焦点环 / disabled 态由相邻 sibling 规则绘制。`prefers-reduced-motion: reduce` 下 spinner `animation:none`、pill / switch / switch-thumb / mode-card / tool-chevron `transition:none`；删除 `.dsh-adv-dot` 与 `dsh-adv-pulse` 关键帧。UI-22：追问 textarea `onKeyDown` 在 `preventDefault` 前守卫 `e.nativeEvent?.isComposing || e.isComposing || e.keyCode === 229`。
- 测试：`test/client.test.mjs` 新增 UI-20 行为（running spinner / loading / 无动作、data-state、BLOCKER 与历史 fallback 徽标、unavailable / cancelled、折叠状态仍显示动作）与 UI-20/21/22 静态契约（语义色条 / 徽标、气泡 / auto-grow 56–120、全部 focus-visible selector、≥32px 命中区、reduced-motion 过渡、3 个 textarea aria-label、summary 入 Tab 陷阱、IME guard 三信号）；`test/client-v010.test.mjs` 驱动真实 `onKeyDown`：组合态（nativeEvent.isComposing / isComposing / keyCode 229）0 POST 且不 preventDefault，Shift+Enter 0 POST，普通 Enter 1 POST 并清空；自动增高 ref 56 / 88 / 120px；footer ghost 清空 / primary 发送 / keyhint、角色标签与两条气泡。`test/v120-packaging.test.mjs` 版本断言 → 1.3.4；23 套件不变。
- 验证：`npm test`（23 套件）、`npm run typecheck`、`npm run check:preset` 通过。DSH 0.3.0-rc.4 真实 Web UI（隔离 `DSH_HOME`、本地假 OpenAI SSE + 真实 `consult_advisor` tool call + sidechat endpoint；真实 `dsh --profile web`）：冻结 v1.3.3 基线 11/11 fixture 检查 + 5/15 UI 目标（复现 dot 脉冲、43 个 <32px 控件、placeholder-only、IME 误发），实现后同一探针 **11/11 fixture + 15/15 验收目标 PASS，0 error**；实测 `data-state=major`、`border-left:2px rgb(245,158,11)`、徽标「重要」，运行态 `hasSpinner:true, hasLoading:true, hasDot:false` 且无动作，完成态动作均 32px；聊天输入 56 / 75 / 120px；56 个 Tab 站 ringVisible 全真、`under32: []`、无 placeholder-only 表单字段；reduce 下 `animated: []`、`spinner.animationName:"none"`；真实 CDP 组合态 Enter（`isComposing:true,keyCode:229`）与合成 composition 均 0 POST / 0 消息，普通 Enter 1 POST 后清空、Shift+Enter 换行 0 POST。1280×900 浅 / 深、1024×768、390×844 touch 共 24 张截图入 `docs/assets/ui-v1.3.4/`，无横向溢出 / 页面错误。**状态**：已推送 `main` 与 tag `v1.3.4`（commit `b40e880`）；publish workflow 成功，npm `@fuyu1993/dsh-advisor-mode@1.3.4` 已成为 `latest`；CI 通过。

### v1.3.5+ · 持续迭代 · 滚动巡检

到这里 22 条已全部有归属；之后的 `1.3.x` **不封版**，按下面的机制持续产生小版本。

> 第二轮已按滚动池认领并排期：`v1.3.5` 与 `v1.4.0` ~ `v1.4.3` 的 6 条新建议见 [第二轮 UI 升级计划](./UI_UPGRADE_PLAN_1.3.5.md)（UI-23 ~ UI-28；原 `v1.3.6` ~ `v1.3.9` 顺延为 `v1.4.0` ~ `v1.4.3`，`v1.4.0` 适配 DSH 0.4.*）。本文件仍保留第一轮的规则；第二轮完成后继续回到下面的滚动池。（v1.3.5 / UI-23 已发布：窄屏与小视口，commit `c926801`，tag `v1.3.5`，npm `@fuyu1993/dsh-advisor-mode@1.3.5`）

**每轮入口（滚动池）**：从以下来源收集候选，先登记再排期：

- 每个版本发布后的 UI 截图复核（浅色 / 深色、各视口）。
- 用户反馈、issue、自动化测试暴露的可用性问题。
- DSH 更新后新增的槽位 / 主题 / 控件。
- 本清单做完后新发现的局部优化（新 ID 从 `UI-23` 开始）。

**初始候选方向**（尚未立项，先做发现与验收，不直接承诺）

1. 深色主题对比度与状态色专项巡检。
2. 800×480 / 窄屏 / 高缩放下弹窗与 header 的适配复查。
3. 文案打磨：长句、重复术语、中英文长度差异。
4. 视觉回归截图基线自动化（建议存 `docs/assets/ui-baseline/<version>/`）。
5. 新 UI 表面（例如未来 DSH 新增的入口）同套 token 与状态语言接入。

**滚动规则**

- 每轮至少 1 个**用户看得见**的改善，最多 1 个 M 或 2 个 S；不为发版凑一条无意义的改动。
- 新项不少于 1 条可验证的验收标准与 1 张截图（涉及主题时至少浅/深色各一张）。
- 连续两个版本没有通过出口检查的主题 → 退回滚动池重新拆小，不带病进入下一轮。
- 同一区域在刚改完的下一版内不重复大改；新 UI 结构的首次打磨除外。

---

## 5. 每轮统一门槛（DoR / DoD）

### DoR · 进入本轮前

- [ ] 清单项有明确 UI-ID、现状截图、代码位置与验收标准（建议清单已具备）。
- [ ] 只涉及 UI；如果改动需要变更 Host / 审阅协议，从本轮移出另开功能计划。
- [ ] 明确本轮不做的内容（防止顺手扩张）。

### DoD · 宣布该版本完成前

- [ ] 本版本清单项的验收里全部勾选；建议清单中对应条目的 `[ ]` 在**真正做完后**再改成 `[x]`，并注明版本号。
- [ ] 更新本文件的进度看板状态（未开始 / 进行中 / 已发布）与发布 commit。
- [ ] `npm test`（23 个套件）与 `npm run typecheck` 通过；相关 `test/client.test.mjs` CSS 断言已更新。
- [ ] 浅色 / 深色 + 1728×1020 / 1280×900 / 1024×600 截图通过；必要时补 800×480。
- [ ] 状态矩阵回归（见建议清单）：关闭、`on_demand`、`hybrid`、运行中、`no_concerns`、`advice`、`unavailable`、`cancelled`、受限路由、同模型提示等。
- [ ] 没有新增未定义的 `--dsw-*` token；zh / en 文案同步；无临时 debug 样式 / 无用文件。
- [ ] 若发版：更新 `package.json` 版本与对应版本说明（以项目现有发布流程为准）。

## 6. 关系与维护

- 建议清单（22 条）：[`docs/UI_OPTIMIZATION_CHECKLIST.md`](./UI_OPTIMIZATION_CHECKLIST.md) —— 记录“为什么、怎么改、如何验收”。
- 本计划：记录“什么时候做、先做哪个、什么算做完”。
- 原有总优化清单：[`docs/OPTIMIZATION_CHECKLIST.md`](./OPTIMIZATION_CHECKLIST.md) —— 功能 / 质量 / 架构优化，已完成项不重复排期。
- 完成 `v1.3.0 ~ v1.3.4` 后，把对应 `UI-xx` 勾选为已完成；`v1.3.5+` 的新增项继续沿用本文件的滚动规则，不重写历史版本。
