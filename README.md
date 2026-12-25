# @fuyu1993/dsh-advisor-mode · 跨预设顾问插件

给 DSH 任意预设（Standard / PTC / 极简 / Cordis / 自定义等）加一个可一键开关的**顾问**：启用后，在现有工作流之上增加一个由你选择的**顾问模型**。主模型照常读代码、改文件、跑命令、做测试；顾问模型**没有工具、不能读文件、不能跑命令、不能修改任何东西**，只负责在关键节点审阅完整对话并给出纠偏建议，最终结果仍由主模型交付给你。未开启顾问的会话不会看到任何顾问工具或提示词。

> 兼容性：本版本适配 **DSH 0.4.0-alpha.1 及以上的 0.4.x**（已在 0.4.0-alpha.1 上验证，`package.json` 的 `engines.dsh` 为 `^0.4.0-alpha.1`），0.3.x 及以下会明确拒绝加载。适配内容见 [`docs/DETAIL.md`](docs/DETAIL.md) 与优化清单的 v0.7.2 一节；v0.7.3 的收口与安全改动（外发脱敏、逐会话横幅、CI 门禁）见优化清单的 v0.7.3 一节；v0.8.0 的模块拆分与基础控制力（取消与手动审阅、计划与风险前检、备用路由、Token 预算、分阶段推理强度、增量 Diff、规则模板与仓库规则）见优化清单的 v0.8.0 一节；v0.9.0 的审阅质量内核（分级结论与采纳跟踪、验证证据卡、改动类型侧重点、提前风险信号、锚定需求清单、压缩后核对、可展开的审阅历史与轻量持久化）见优化清单的 v0.9.0 一节；v0.10.0 的体验提速与人机交互（后台定期巡检与 `NO_CONCERNS` 早停、自适应巡检间隔、单价与费用预算、侧边对话「追问顾问」、建议卡片采纳 / 忽略 / 追问、后台系统通知、Markdown 审阅报告导出）见优化清单的 v0.10.0 一节；v1.0.0 的解耦开放与工程化（`@fuyu1993/dsh-advisor-mode/core` 独立运行时、`advisor/reviewed` 事件、供应商分级信任、JSDoc 类型检查与 DSH 兼容性矩阵、离线回放评测、滚动摘要）见优化清单的 v1.0.0 一节；v1.1.0 的 Host 级跨预设解耦（一次挂载覆盖任意预设、默认关闭、任意预设一键开关、关闭时零工具/提示词污染、按 Agent 动态工具与协议段、历史 advisor 预设平滑过渡）见优化清单的 v1.1.0 一节；v1.2.0 移除默认 `advisor` 预设、仅保留可选的 `legacy-preset.patch.yml` 用于恢复历史会话，并把 `check:preset` 转为 Host 挂载与 DSH 0.3 契约校验，见优化清单的 v1.2.0 一节；v1.2.1 修复 DSH 0.3.0-rc.2 / Cordis 4.2 插件上下文读取 `ctx.root` 抛 `cannot get property "root" without inject` 导致插件无法启动的问题；v1.3.0 的顾问设置弹窗骨架重排（状态条 + 显式开关、独立模型页、固定单滚动正文区、底部仅「完成」、作用域文案合并、警告色 token 修复）见 UI 优化清单的 v1.3.0 一节；v1.3.1 的视觉尺度与设置区（四档字号与 4px 栅格、圆角与按钮四变体、三张介入方式说明卡与间隔 stepper、头部一行说明与「数据范围」折叠、后台通知 switch）见 UI 优化清单的 v1.3.1 一节；v1.3.2 的模型选择体验（模型行降噪、推理强度标签中文化、搜索图标 / 清除 / 结果计数与 sticky 搜索栏和分组标题）见 UI 优化清单的 v1.3.2 一节（tag `v1.3.2` 触发 publish workflow 成功，npm `@fuyu1993/dsh-advisor-mode@1.3.2` 已成为 `latest`）；v1.3.3 的运行态表面（胶囊三态统一、立即审阅改为图标按钮、两行语义化 dock）见 UI 优化清单的 v1.3.3 一节（tag `v1.3.3` 触发 publish workflow 成功，npm `@fuyu1993/dsh-advisor-mode@1.3.3` 已成为 `latest`，commit `87a3e76`）；v1.3.4 的工具卡、追问与无障碍（顾问工具卡的语义色条 / 结论徽标、运行态 spinner + 加载占位、完成态无需展开即可采纳 / 忽略 / 追问；追问气泡统一 12px 圆角与浅蓝 / 浅灰卡片、输入框 2–5 行自动增高、ghost 清空 + primary 发送与快捷键提示；全量 focus-visible、≥32px 命中区、reduced-motion 适配、三个 textarea 的 aria-label 与中文输入法 Enter 保护）见 UI 优化清单的 v1.3.4 一节（tag `v1.3.4` 触发 publish workflow 成功，npm `@fuyu1993/dsh-advisor-mode@1.3.4` 已成为 `latest`，commit `b40e880`）。v1.3.5 的窄屏与小视口（≤520px 视口下介入方式卡改单列、状态条换行且「顾问 / 状态 / 介入方式」完整可读、模型名独占一行可省略并带完整 title、800×480 与 200% 缩放收紧弹窗固定区域留白）见第二轮 UI 升级计划的 v1.3.5 实施记录（tag `v1.3.5` 触发 publish workflow 成功，npm `@fuyu1993/dsh-advisor-mode@1.3.5` 已成为 `latest`，commit `c926801`）。

设计参考 MiniMax Code 的顾问（Advisor）模式：快模型干活、强模型把关，同时支持**按需咨询**、**定期审阅**与**混合**三种介入方式，并支持在**对话前**和**对话过程中**随时选择与切换顾问模型、推理强度和介入模式。

## 和标准模式的关系（v1.2.0）

- 直接使用任意内置预设（Standard、PTC、极简、Cordis 等）。顾问运行时以 Host 顶层插件形式挂载一次，默认关闭；在输入框模型菜单、首页胶囊或 `/advisor` 中一键开启即可获得完整顾问能力，未开启时不注入任何顾问工具或提示词（详见下节）。
- **v1.2.0 起默认不再注册 `advisor`（「顾问模式」）预设**：默认 `cordis.patch.yml` 只剩 Host 级 `advisor-core` 与 `advisor-mode-api` 两行，Standard 的 24 条插件克隆清单已彻底移除，不再随 DSH 升级漂移。
- 历史 `agentPreset: 'advisor'` 会话如需恢复，按需启用独立的可选文件 `legacy-preset.patch.yml`（见下节「从 v1.0 / v1.1 升级」）；不启用它时任何新对话都不受兼容文件影响。
- 仍支持单独把 `@fuyu1993/dsh-advisor-mode/core` 作为预设内插件行挂载（v1.0.0 方式），见下节末尾。

## 在任何预设中启用顾问（v1.1.0 · DECOUPLE-1 ~ DECOUPLE-8）

从 v1.1.0 起，顾问运行时挂载在 **Host 顶层**（一次挂载），因此默认就适用于 Standard、PTC、极简、Cordis 及任意自定义预设，不再需要复制 Standard 的 24 条插件清单。安装/启用插件本身不改变未开启会话的行为：**`defaultEnabled: false`，所有普通预设默认关闭**，在任意会话里一键开启即可：

- **输入框模型菜单** → 「顾问 / Advisor」：始终显示当前状态（已关闭 / 模型名·模式），点击打开配置面板；
- **新任务首页**：轻量胶囊「顾问 · 已关闭」，点击打开配置面板并启用；
- **会话标题栏**：仅当顾问已开启（或正在运行）时显示实时状态胶囊，未开启的普通会话不显示；
- **`/advisor` 斜杠命令**：任意可用预设中可用，支持一键「开启顾问」（沿用已保存模型）、「关闭顾问」（保留模型）或直接选模型并自动开启；
- **配置面板顶部**：显式开关「为本会话启用顾问」/「新对话默认启用顾问」；对话中途关闭会先弹出温和确认（说明将移除顾问工具与协议指令、保留已选模型、可能影响提示词缓存复用）。

### 启用判定语义

`~/.dsh/advisor-mode.json` 新增可选 `enabled: boolean`（顶层全局默认 + 每会话覆盖，`sessions[id].enabled`），与已选模型 `selection` 相互独立：关闭顾问不会抹掉已选模型，下次开启即恢复。判定优先级从高到低：

1. 子代理（`parentSession`）永不独立开启，沿用 FIX-4；
2. 预设命中 `excludedPresets`（默认 `['chat']`，大小写不敏感；显式配 `[]` 可放开）→ 始终关闭；
3. 会话显式 `sessions[id].enabled`（`true` / `false`）；
4. 历史 `agentPreset: 'advisor'` 会话默认视为开启（除非会话显式关闭）；
5. 全局顶层 `enabled`（在空白会话/全局范围切换时写入）；
6. Host 级配置 `defaultEnabled`（默认 `false`；单独把 `./core` 挂进自定义预设或不经 Host 挂载的兼容场景默认 `true`）。

未开启的会话：`AgentToolRegistry` 为该 Agent 返回 `[]`（零工具 schema），动态 `systemPrompt.section` 返回空串（零提示词文本），所有生命周期钩子（`agent/pre-step`、`agent/turn-stopping`、`tools/pre-execute`、`tools/execute`、`agent/inbox/inserted`、`session/event`）入口直接放行，不分配任务状态、不运行 git 探测。开启后按介入方式动态下发工具：`on_demand` / `hybrid` 为 `consult_advisor` + `advisor_models` + `advisor_select`，`proactive` 仅保留 `advisor_models` + `advisor_select`；切换模式或关闭时立即同步所有活跃 Agent 的工具集。系统提示词段带 `retirement` 退场文案；关闭后工具即时消失、协议段返回空串，重新开启时由 DSH 系统提示词服务自动发送恢复提示。

### Host 级配置（`cordis.patch.yml` 顶层 `advisor-core`）

除原有配置项外，新增：

| 键 | 默认 | 含义 |
| --- | --- | --- |
| `defaultEnabled` | `false`（Host 级挂载） | 未显式开关时是否默认启用顾问；安装插件不改变未开启会话行为 |
| `excludedPresets` | `['chat']` | 始终不启用顾问的预设 id 列表（大小写不敏感；`[]` 表示不排除任何预设） |

同一个 Host 如果用旧配置既在顶层挂载 `advisor-core` 又在某个预设里单独挂载 `./core`，后来的重复实例会自动让位（Host 级优先），不会重复注册工具或触发双倍审阅。

### v1.2.0：移除默认预设与历史会话兼容

- **默认装配只有两行**：`advisor-mode-api`（`hostUi: true`）与 `advisor-core`（`defaultEnabled: false`、`excludedPresets: [chat]`）。默认 `cordis.patch.yml` 不再包含任何 `@deepseek-ai/dsh-agent-preset` 行，也不再注册 `advisor` 预设。
- 历史 `agentPreset: 'advisor'` 会话直接恢复时，`dsh-agent-preset-registry` 会报 `agent-preset/not-found`。这类会话可**按需启用**独立的可选文件 `legacy-preset.patch.yml`（不随插件包自动加载）：它恢复 `advisor` 预设声明（沿用 Standard 的 24 条插件清单，但不再带自己的顾问插件行，顾问运行时仍由 Host 级 `advisor-core` 提供）。旧会话恢复后默认开启顾问（`DECOUPLE-1` 的历史兼容规则）；不再需要时移除该可选覆盖即可。
- 仍支持只把 `@fuyu1993/dsh-advisor-mode/core` 单独挂进一个自定义预设（v1.0.0 的用法）而无需 Host 级挂载；此时该预设默认视为启用，保持向后兼容。

### v1.2.1：Cordis 4.2 根上下文兼容修复

- 修复在 DSH 0.3.0-rc.2 / Cordis 4.2 下启动时报 `cannot get property "root" without inject`：`core.js` 不再读取插件上下文中未声明的 `ctx.root`，改为通过 `Context.root`（`Symbol.for('cordis.root')`）读取共享的 Host 根上下文，重复挂载保护语义不变。
- 回归测试将假上下文改为与 Cordis 一致的严格代理，访问 `ctx.root` 会直接失败；`npm test`（23 个测试套件）与 `npm run typecheck` 通过。

### v1.2.2：顾问设置弹窗模型列表可见性修复

- 修复顾问设置弹窗里搜索框下方的模型列表被上方设置区挤到几乎 0 高度、看不到顾问模型的问题：`.dsh-adv-dialog` 改为固定可视高度并把上方设置区限制为可独立滚动，`.dsh-adv-list` 获得最小高度并独立滚动，搜索框/标题栏/底部按钮不再被压缩。侧边「追问顾问」页签的消息列表同步撑满剩余高度。
- 该问题只是 CSS Flexbox 布局问题，模型目录与 `/api/advisor-mode/state?providers=1` 数据本身正常；在修复版本安装前可先用 `/advisor` 斜杠命令选择顾问模型并自动开启。
- 回归保护：`test/client.test.mjs` 增加弹窗布局 CSS 断言；`npm test`（23 个测试套件）、`npm run typecheck`、`npm run check:preset` 通过；同时在 DSH 0.3.0-rc.3 的真实 Web UI（临时 DSH_HOME）用 Playwright 验证了多种视口与追问顾问页签。


### v1.3.0：顾问设置弹窗骨架重排（UI-01 ~ UI-07、UI-15）

- **首屏只留决策**：弹窗结构改为「标题 → 状态条 → 页签 → 单一正文区 → 底部完成」。标题下方的状态条固定显示 `● 顾问 已开启 · <模型> · <介入方式> · 每 N 步`（关闭时为 `○ 顾问 未开启`），右侧是显式开关；关闭态同位置是实心主按钮「在此对话启用顾问 / 为本次对话启用顾问」。浏览器/窄窗下不滚动即可看到状态、启用、模型与介入方式。
- **模型目录独立成页**：设置页首屏只保留「状态 / 启用 / 顾问模型摘要 / 介入方式 / 巡检间隔」；点击模型摘要或状态条里的模型名进入独立的「选择顾问模型」页（搜索框 + 图标刷新按钮 + 模型列表 + 返回设置），不再与启用设置抢高度，v1.2.2 的「模型列表可见」布局回归保留。**「高级与历史」默认折叠**，收纳后台系统通知、用量与审阅统计、审阅历史（含 `⋯` 菜单里的导出报告）、锚定需求清单与自定义审阅规则。
- **单一滚动容器**：弹窗自身 `overflow:hidden`，同一时刻只由 `.dsh-adv-body`（设置 / 模型页）或 `.dsh-adv-chat-list`（追问页）滚动；标题栏、状态条、页签与底部始终可见，移除了旧 `.dsh-adv-controls` 嵌套滚动与历史正文内部小滚动条。
- **一个视图一个主按钮**：补齐 `.dsh-adv-primary` 的真实样式（品牌实心背景 + 对比文字 + hover / active / focus-visible / disabled），关闭态不再淡化；关闭态主操作 = 启用顾问、编辑需求时 = 保存需求、其余 = 底部完成或「发送追问」。底部只留「完成」，立即审阅保留在会话 header 入口，刷新模型成为模型页搜索框尾部图标按钮，导出报告移入高级与历史里的文字菜单。
- **作用域说法合并**：进行中的对话（Host 模式）只显示「在此对话启用顾问」+ 次级复选框「同时设为新对话默认」，移除「默认仅应用于当前对话」等并列说法；「新对话默认启用顾问」只在首页 / 新对话出现；「跟随全局默认」仅在存在会话覆盖时显示。
- **不可用的「追问顾问」有解释**：未满足条件时页签为 `aria-disabled` 并显示可见原因（开始对话后 / 启用顾问后 / 选择顾问模型后 / 两者都需满足），条件满足立即恢复可用。
- **主题 token 修复**：警告色统一改用 DSH 实际定义的 `--dsw-alias-state-warn-primary`（`state-warning-primary` 在代码中为 0 处）；移除 `client.js` 中所有已定义 `--dsw-*` 变量上的硬编码 fallback，圆角复用 `--dsw-radius-lg` / `md` / `sm`。
- **验证**：`npm test`（23 个测试套件）、`npm run typecheck`、`npm run check:preset` 通过；在 DSH 0.3.0-rc.3 真实 Web UI（临时 DSH_HOME + Playwright）按 1728×1020 / 1280×900 / 1024×600、浅色 / 深色实拍，均为单一滚动区、状态条单行、首屏主操作唯一；Esc 关闭与 Tab 焦点陷阱复查通过。截图存于 `docs/assets/ui-v1.3.0/`，计划与逐条验收见 `docs/UI_OPTIMIZATION_PLAN.md` / `docs/UI_OPTIMIZATION_CHECKLIST.md`。

### v1.3.1：视觉尺度与设置区（UI-08、UI-09、UI-10、UI-14、UI-16）

- **四档字号与 4px 栅格**：字号收敛为 12 / 13 / 14 / 20 四档（辅助 / 正文 / 分组标题 / 弹窗标题），正文 13px、行高 1.5，信息文字不再出现 10–11px；间距统一走 4px 栅格。
- **圆角与按钮规格**：圆角只用 `--dsw-radius-sm/md/lg` + `999px`；按钮归一为 `.dsh-adv-btn`（secondary 默认 32px）/ `.dsh-adv-primary` / `.dsh-adv-ghost` / `.dsh-adv-icon`（32px）四个语义变体，另有 `.dsh-adv-btn-sm` / `.dsh-adv-icon-sm`（v1.3.1 为 28px，v1.3.4 起提升为 32px）紧凑尺寸，旧的独立外观按钮样式已移除。
- **介入方式说明卡 + 间隔 stepper**：三张 `role="radio"` 卡片（标题 + 说明 + 选中圆点）替代文字按钮与下方 11px 长解释；巡检间隔改为「每 [−] [n] [+] 步」stepper，− / + 立即保存，Enter / 失焦保存，Esc 还原草稿，无「应用」按钮、无内联样式，`on_demand` 时隐藏。
- **头部降噪**：弹窗宽 540 → 600px，头部只留一行短说明（1440 宽实测单行），完整告知收进「数据范围」`details`；受限路由提示仍直接显示在 header。
- **后台通知 switch**：通知 checkbox 改为与启用开关同款的 `role="switch"` 控件，点标签或开关均可切换，独立状态文案可见，权限为 denied / unsupported 时保持禁用与说明。
- **验证**：`npm test`（23 个测试套件）、`npm run typecheck`、`npm run check:preset` 通过；DSH 0.3.0-rc.3 真实 Web UI 实拍浅 / 深色多视口截图存于 `docs/assets/ui-v1.3.1/`。**已发布**：tag `v1.3.1` 触发 publish workflow 成功，npm `@fuyu1993/dsh-advisor-mode@1.3.1` 已成为 `latest`（commit `53e88a9`）。

### v1.3.2：模型选择体验（UI-11、UI-12、UI-13）

- **模型行降噪**：名称改为 13px/600 + 12px 弱色 `provider / model` 副行；`1M` / `128K` 等上下文徽标只保留 1 个（`≥500_000` 时徽标 `title` / `aria-label` 附「大窗口·高用量」，不再单独渲染一枚文字徽标）；「视觉」改为眼睛 SVG 图标（`role="img"` + `aria-label` / `title`「视觉」）；受限路由的琥珀色徽标保留。
- **选中态更明确**：选中行加 `aria-current="true"`、2px 左侧强调条与实心 radio 圆点（未选中为空心圆），不再依赖最右侧 ✓ 或单一颜色；行内 gap / 换行防止横向溢出。
- **推理强度中文化**：`formatEffort` 统一映射（中文 off→关闭、none→关闭、minimal→最低、low→低、medium→中、high→高、xhigh→极高、max→最高，默认保留；英文界面原样，未知值原样回退），复用于模型 effort 按钮、header / hero 胶囊正文与 title、composer 模型菜单值；提交仍用 raw 值（按钮保留 `data-effort` 原值）。
- **搜索与分组**：搜索框内加图标、非空时的清除按钮与结果计数状态行（`N 个模型 · M 个提供方`）；搜索栏与 provider 分组标题 sticky；无结果 / 空目录显示轻图标；保留 ↑↓ / Enter 选择；Esc 先清空搜索、再按一次才关弹窗（焦点不在输入框时同样生效），IME 合成期间不把 Escape / 方向键 / Enter 当作搜索操作。
- **验证**：`npm test`（23 个测试套件）、`npm run typecheck`、`npm run check:preset` 通过；DSH 0.3.0-rc.3 真实 Web UI 实拍（11 个模型 / 2 个提供方，含过滤、无结果、1024×600 sticky 滚动态与浅 / 深色）存于 `docs/assets/ui-v1.3.2/`。**已发布**：tag `v1.3.2` 触发 publish workflow 成功，npm `@fuyu1993/dsh-advisor-mode@1.3.2` 已成为 `latest`（commit `794adda`）。

### v1.3.3：运行态表面（UI-17、UI-18、UI-19）

- **胶囊三态统一**：关闭 = 透明中性 ghost（无虚线，`PowerGlyph` + 灰色文字）；开启 = 12% 浅蓝底 + 35% 蓝边 + 蓝字混合色（`color-mix(business-primary 55%, label-primary)`）+ `AdvisorGlyph`；运行中 = 蓝色实底（`color-mix(business-primary 88%, label-primary)`，浅色变深 / 深色变浅）+ 反色文字 + `SpinnerGlyph`（取代脉冲点）。三态都保留文字、图标与颜色三重编码，末尾新增 chevron 表示可展开设置；受限 / 定期 / 混合仍是附加小徽标（running 时隐藏）。hero 与 header 共用同一外观，header 另按 DSH `titleRow` 容器自适应（`max-width:min(200px,30cqw)`；容器 ≤620px 时隐藏非安全模式标签）；实测浅 / 深色正文对比度：running 5.09 / 9.0，on 7.57 / 9.4，标签 7.03 / 7.54。
- **立即审阅独立**：`AdvisorReviewButton` 从胶囊改为 32px ghost 图标按钮（`.dsh-adv-btn.dsh-adv-ghost.dsh-adv-icon.dsh-adv-review-now` + `ReviewNowGlyph` 播放环），`aria-label` 仍为「立即审阅」、`title` 仍为「让顾问现在审阅当前进展」；请求进行中显示 `aria-busy="true"` + spinner，审阅运行中隐藏。
- **两行 dock**：运行 dock 第一行为主句 + 计时（计时文本 `aria-hidden`，不刷读屏），第二行为模型 · 备用路由 · 受限 · 阶段/字数 · 已等待（≥15s）· 打断提示（≥35s），右侧固定「取消咨询」按钮（`flex:none`，1280 / 1024 始终可见）；无 progress / 缺 `startedAt` 时不出现空行或悬空分隔符。结束态 `no_concerns`（success 勾 + 淡绿底）、`unavailable`（error 叹号 + 淡红底）、`cancelled`（neutral 减号 + 中性底）、`advice` / `blocker`（琥珀 spark / 红色 alert + `[阻断]` 前缀）均有 `data-state`、专属图标与底色；标题保持 `label-primary`，图标用 `color-mix(状态色 55%, label-primary)`；`role="status"`、TTL（8 / 15 / 20 / 30 秒）与 dismiss 逻辑不变。
- **dock 位置**：运行中 / 结束态的 dock 小浮窗从底部 footer 行（`conversation.composer.dock`）改挂到 `conversation.input.dock`（与 GoalBar / Todo 同一输入区 dock 列表），显示在**输入卡片正上方中央**：`box-sizing:border-box; width:max-content; max-width:min(720px, calc(100% - 32px)); margin:0 auto;`，与输入卡片之间是 composerStack 的 6px gap；不再用 portal / fixed，也不再占底部状态行。实测 1280：dock 中心 776.5（= 输入卡片中心）、顶 705、卡片顶 769.5（gap 6）；1024：中心 648.5；1024 侧栏 420：中心 718.5。
- **验证**：`npm test`（23 个测试套件）、`npm run typecheck`、`npm run check:preset` 通过；`test/client.test.mjs` 新增 v1.3.3 行为 + 静态契约，`test/host-decouple.test.mjs` 增加状态化迁移（on → running → no_concerns，review 按钮 busy 态），`test/trust.test.mjs` 同步受限运行态表达式。DSH 0.3.0-rc.4 真实 Web UI 实拍（隔离 `DSH_HOME` + 本地假 OpenAI 流式端点，zh-CN + en-US，1280×900 与 1024×600 全量探针各 29/29 PASS）存于 `docs/assets/ui-v1.3.3/`；真实 UI 计算式实测对比度：dock 标题浅 / 深 15.11–17.46 / 9.72–11.57，次行 4.64–5.36 / 6.74–8.03，图标 4.8–8.1 / 5.53–7.59；1024 侧栏 420 时胶囊自动缩至 167px 并隐藏模式标签，标题与按钮仍完整可见。**已发布**：tag `v1.3.3` 触发 publish workflow 成功，npm `@fuyu1993/dsh-advisor-mode@1.3.3` 已成为 `latest`（commit `87a3e76`）。

### v1.3.4：工具卡、追问与无障碍（UI-20、UI-21、UI-22）

- **顾问工具卡**：`.dsh-adv-tool` 带 `data-state` 与 2px 左侧语义色条（running = business、blocker / unavailable = error、major / minor = warn、none = success、cancelled / interrupted 中性）；头部新增严重度 / 结论徽标，严重度优先读 `state.reviews.recent` 同轮次记录（`noConcerns` → 无问题），缺失时回退到工具结果首行的 `BLOCKER / MAJOR / MINOR / NONE`，英文徽标不再露出裸 `none`。运行态用 `SpinnerGlyph` +「审阅中」+ 加载文案 + 3 行骨架（`aria-busy`），不再用脉冲点；完成态才显示「采纳 / 忽略 / 追问」，并移到可折叠正文之外——不展开也能直接采纳或追问。
- **追问面板**：用户气泡 = 12% business 叠 `bg-base` 的浅蓝、顾问气泡 = `bg-module-platform` 浅灰卡片，统一 `--dsw-radius-md`（12px）与 12px/600 角色标签；textarea `rows=2` 随内容自动增高并夹在 2–5 行（56–120px，`resize:none`）；规则、需求清单与追问三个 textarea 均补 `aria-label`；footer 常显「Enter 发送 · Shift+Enter 换行」，清空改为 ghost、发送保持唯一 primary；中文输入法组合态 Enter（`nativeEvent.isComposing` / `isComposing` / `keyCode 229`）直接放过，不再误发送，Shift+Enter 仍换行。
- **无障碍收口**：补齐 `.dsh-adv-menu-cell`、审阅历史 / 需求 summary、checkbox 的焦点环，并把 summary 纳入弹窗 Tab 焦点陷阱；紧凑按钮 / 图标、胶囊、间隔输入、状态栏模型按钮、开关（44×32）、折叠 summary、label 与 checkbox（包裹为 32×32 热区）全部达到 ≥32px 命中高度；`prefers-reduced-motion: reduce` 下 spinner 不再旋转，pill / switch / mode-card / tool chevron 的过渡全部关闭。
- **验证**：`npm test`（23 个测试套件）、`npm run typecheck`、`npm run check:preset` 通过；`test/client.test.mjs` / `test/client-v010.test.mjs` 新增 UI-20/21/22 的行为与静态契约（工具卡状态 / 徽标 / 折叠动作，气泡与输入区，2–5 行夹取，IME 三种组合态信号，Tab 陷阱含 summary，focus-visible / ≥32px / reduced-motion 规则）。DSH 0.3.0-rc.4 真实 Web UI（隔离 `DSH_HOME` + 本地假 OpenAI SSE / tool call / 追问 endpoint）基线 v1.3.3 → v1.3.4：fixture 检查 11/11、验收目标从 5/15 → **15/15 PASS**（0 error），1280×900、1024×768、390×844 touch 共 24 张截图存于 `docs/assets/ui-v1.3.4/`；实测 56 个 Tab 站焦点环全部可见、未命名表单字段 0、命中区无 <32px 项、真实 CDP 中文组合态 Enter 0 POST、普通 Enter 1 POST 且清空、Shift+Enter 换行且 0 POST；聊天输入高度 56 → 75 → 120px；运行态 spinner / 骨架、完成态 2px 语义边与「重要」徽标均实测。**已发布**：tag `v1.3.4` 触发 publish workflow 成功，npm `@fuyu1993/dsh-advisor-mode@1.3.4` 已成为 `latest`（commit `b40e880`）；CI 通过。

### v1.3.5：窄屏与小视口（UI-23）

- **窄屏断点（≤520px CSS 视口，纯 CSS 媒体查询，无 JS resize）**：弹窗遮罩收紧到 8px 边距、弹窗宽度 `calc(100vw - 16px)`、高度最高 `94vh`；头部 / 页签 / 正文区 / 底部 / 列表 / 搜索栏 padding 收紧到 16px 侧边；`.dsh-adv-mode-cards` 由三列改为单列，标题不再折成「按需咨 / 询」，说明不再按单字折行；`.dsh-adv-tab` 与焦点命中区保持 ≥32px。
- **状态条换行**：`.dsh-adv-statusbar` 允许 `flex-wrap`，`.dsh-adv-status-main` 改为 `flex:1 1 0%` + `flex-wrap:wrap` + `white-space:normal`，「顾问 / 已开启 / 介入方式（含「每 N 步」）」完整可读；模型名移到独占一行（`flex:1 1 100%`，仍可省略号），按钮 `title` 改为 `顾问模型: <完整模型名>`；换行后隐藏多余的分隔符（`.dsh-adv-status-sep-meta`），开关固定在第一行右侧不被超长模型名挤走。
- **矮视口（≤560px 高度，如 800×480、1280×900 @200% 缩放 → 640×450、1024×600 @200% → 512×300）**：头部 8/16/4px、状态条 4px、页签 4px、底部 8px、正文 12px 收紧，弹窗可用高度提升到 94vh；正文仍是唯一滚动容器，底部「完成」始终在视口内。
- **验证**：`npm test`（23 个测试套件）、`npm run typecheck`、`npm run check:preset`（经 Electron 运行时）通过；`test/client.test.mjs` 新增断点与 `white-space` 契约、状态模型 `title` 与 `.dsh-adv-status-sep-meta` 行为断言。DSH 0.3.0-rc.4 真实 Web UI（隔离 `DSH_HOME` + 本地假 OpenAI，冻结 v1.3.4 基线对比）：fixture 检查 11/11；验收目标从基线 2/8 → **9/9 PASS**（390×844 touch @2x 单列卡片 / 状态条换行 / 超长模型省略与 title / 定期审阅文案完整；800×480 三列标题完整 + 紧凑留白；640×450 与 512×300 @200% 缩放不破版；1728×1020 / 1280×900 / 1024×600 桌面回归；所有视口 0 个 <32px 命中区、0 横向溢出）；1280×900 / 1024×600 浅深色对话框区域与 v1.3.4 基线**逐像素一致**（差异仅在遮罩后的背景页）。截图存于 `docs/assets/ui-v1.3.5/`（`before/` 7 张 + `after/` 17 张）。**已发布**：已推送 `main` 与 tag `v1.3.5`（commit `c926801`）；publish workflow 成功，npm `@fuyu1993/dsh-advisor-mode@1.3.5` 已成为 `latest`。

### v1.4.0：DSH 0.4.* 适配与浅色对比度（UI-24）

- **DSH 0.4.\* 适配**：`engines.dsh` 从 `^0.3.0-rc.1` → `^0.4.0-alpha.1`（DSH 0.3.x 及以下会明确拒绝加载）；README / `docs/DETAIL.md` 的兼容性声明、`scripts/check-preset.mjs`、CI 的契约检查安装范围与 `dsh-compat.yml` 的 dist-tag 矩阵（新增 `alpha`）同步到 0.4.*。已对照 DSH 0.4.0-alpha.1 升级指南（`v0.3.0-rc.4` / `v0.4.0-alpha.1` 两节）核对插件使用的 `tools` / `systemPrompt` / `agentPresets` / `session/event` / `agent/*` / `tools/*` API：没有条目触及；0.4.0-alpha.1 下 `npm test`（23 套件）、`npm run typecheck`、`npm run check:preset` 与真实 Web UI（设置弹窗、模型页、追问 tab、立即审阅、工具卡、审阅历史）通过；无兼容层代码改动。
- **UI-24 对比度**：弱提示文本（`.dsh-adv-hint`、`.dsh-adv-tab-reason`、`.dsh-adv-search-meta`、`.dsh-adv-group h3`、recent / meta / title、spend、tool-sec、id、efforts-lbl、chips-label、chat-role、notify-status、action-done、menu-val、status-sep 等）从 `label-tertiary` 改为 `label-secondary`；语义文字（warn / error / scope-link / 状态条启用态 / 选中 chip 与 effort / 采纳按钮）统一使用已验证的 `color-mix(55% state, label-primary)`；`受限` badge 文字用 50% warn mix 以覆盖键盘高亮行；状态边线（采纳、受限 badge、pill 开启、disable-confirm、dock 四个状态、tool 语义条 / badge 边线）改为不透明 55% mix。未改 DSH 全局 token、背景色、布局或字号。
- **验证**：`npm test`（23 个测试套件）、`npm run typecheck`、`npm run check:preset`（DSH 0.4.0-alpha.1）通过；`test/client.test.mjs` 新增 UI-24 静态契约，`test/v120-packaging.test.mjs` 版本断言 1.4.0。真实 DSH 0.4.0-alpha.1 Web UI（隔离 `DSH_HOME` + 本地假 OpenAI / 模型目录）`getComputedStyle` 实测：修复前同 7 状态浅色 74 / 227、深色 4 / 228 条启用文本 <4.5:1；修复后同为 0（加工具卡 major / 错误态共 245 条仍 0），最低浅 4.88、深 6.09；6 个视口（1728×1020 / 1280×900 / 1024×600 / 800×480 / 640×450 zoom200 / 390×844 touch@2x）× 浅深 overview 均 0 条 <4.5:1（最低 800×480 浅色 4.82）；focus ring / 状态边线 3.91–11.63。未修项：`aria-disabled` 追问 tab 浅 3.71（WCAG 1.4.3 豁免）、`--dsw-alias-border-l2` 中性 hairline 1.25（归滚动池高对比度 / forced-colors）。审计表 `docs/assets/ui-v1.4.0/contrast.md`；截图 `docs/assets/ui-v1.4.0/{before,after}/`。
- **状态**：已发布（tag `v1.4.0`；commit `2a034b9`；publish workflow 成功，npm `@fuyu1993/dsh-advisor-mode@1.4.0` 已成为 `latest`）。`package.json` 为 1.4.0。

### v1.4.1：界面英文收口（UI-25）

- **工具卡正文结构化**：新增 `splitAdvisorToolBody` / `parseAdvisorSpend` / `formatTaskSpend` 纯函数，只识别 `tools.js` render 输出的 `Severity: (MINOR|MAJOR|BLOCKER) — …`（含 ` · ` 连接的 note 尾部严重度）、`usage: …`、`advisor so far: …` 行：`Severity` 由头部徽标表达，`usage` 渲染为「本轮用量: 输入 180 · 输出 91」，`advisor so far` 渲染为「本任务顾问用量: 1 次调用 · 输入 180 · 输出 91 · 耗时 6.9s」（缓存 / 思考 / 费用有则保留）；主文与白名单以外的行原样保留，解析失败回退原文，不把顾问文本当 HTML 注入。**未改 `tools.js`**（render / schema / prompts 均未动）。
- **审阅历史与追问**：中文界面审阅历史元信息 `in / out` → `输入 / 输出`（英文仍自然）；`chatPlaceholder` 去掉重复键位提示（中文「向顾问提问…」/ 英文 "Ask the advisor…"），footer `chatKeyHint` 保留唯一一处，输入框 `aria-label` 不变。
- **测试**：`test/client.test.mjs` 新增 UI-25 行为契约（完整主文、白名单、畸形回退、组合 note 的 Severity 去除、不注入 HTML、中英双语与审阅历史单位）；`test/client-v010.test.mjs` 更新 placeholder 断言并校验键位提示只出现一次；`test/v120-packaging.test.mjs` 版本断言 1.4.1。23 套件不变。
- **验证**：`npm test`（23 个测试套件）、`npm run typecheck`、`npm run check:preset` 通过；真实 DSH 0.4.0-alpha.1 Web UI（隔离 `DSH_HOME` + 本地 fake provider）13/13 检查通过：展开 `consult_advisor` 工具卡显示本轮 / 本任务用量且无 `Severity:` / `usage:` / `advisor so far:`；审阅历史显示「输入 180 · 输出 91」；追问 placeholder 为「向顾问提问…」、footer `Enter 发送` 只出现 1 次；工具卡与追问页的浅 / 深文本对比度仍无 <4.5:1。截图 `docs/assets/ui-v1.4.1/{before,after}/`（after 6 张：浅深 × tool-expanded / review-history / chat-placeholder；before 4 张 v1.4.0 状态），验证报告 `docs/assets/ui-v1.4.1/verify-report.json`。
- **状态**：已发布（tag `v1.4.1`；commit `33e75a7`；publish workflow 成功，npm `@fuyu1993/dsh-advisor-mode@1.4.1` 已成为 `latest`）。`package.json` 为 1.4.1。

### v1.4.2：审阅历史去重（UI-26）

- **同一轮只出现一次**：审阅历史里每个 `state.reviews.recent` 条目现在只渲染一条 `[$round] summary`；原先 `dsh-adv-recent-actions` 的重复列表（第二份 `[n] summary` + 表态按钮）已删除。每条历史记录用 `.dsh-adv-recent-record` 包住自己的可折叠详情与表态行：有正文时 `<details class="dsh-adv-recent-entry">` 里是 summary / 元信息 / 正文，无正文的持久化条目是条目 div + 元信息；同条目的 `entryActions` 行位于内层 `<details>` 外，打开「审阅历史」后无需先展开每条正文即可看到按钮，且按钮不在 `<summary>` 内。
- **表态行为不变**：采纳 / 忽略 / 追问仍只给 `noConcerns !== true` 且 `severity !== "none"` 且 round 为正数的轮次；采纳 / 忽略后「已采纳 / 已忽略」徽标与另一按钮的 disabled 态、`userAction`、`data-kind` / `data-round`、`dsh-adv-feedback-btn` / `dsh-adv-followup-btn` 定位和 handleFeedback / askFollowup 均保持；clean / `none` 轮没有按钮。`.dsh-adv-recent-record > .dsh-adv-entry-actions` 用 12px 左缩进与元信息 / 正文对齐。
- **测试**：`test/client.test.mjs` 的 recent fixture 扩到 6 条（有 / 无 body、noConcerns、severity none、round 0），断言每轮 summary 文本叶恰 1 次、1 个 action group（2 feedback + 1 followup，仅可表态轮）、actions 在 record 内且不在内层 details 内、所有 summary 内无 button、旧 `dsh-adv-recent-actions` 不存在；`test/client-v010.test.mjs` 扩充采纳 / 忽略后的禁用态与剩余动作 / 追问回归，`test/v120-packaging.test.mjs` 版本断言 → 1.4.2。
- **验证**：`npm test`（23 套件）、`npm run typecheck`、`npm run check:preset` 通过；真实 DSH 0.4.0-alpha.1 Web UI 8/8 检查通过：审阅历史展开后每轮 1 条 summary、旧重复块 / title 0、1 个 action group 3 按钮且无 summary 内按钮、内层 details 折叠时 actions 仍可见；浅深对比扫描 0 个 <4.5:1。截图 `docs/assets/ui-v1.4.2/{before,after}/`（after：collapsed + expanded × 浅深 4 张；before：v1.4.1 重复态 2 张），报告 `docs/assets/ui-v1.4.2/verify-report.json`。
- **状态**：已发布（tag `v1.4.2`；commit `920c5dc`；publish workflow 成功，npm `@fuyu1993/dsh-advisor-mode@1.4.2` 已成为 `latest`）。`package.json` 为 1.4.2。


### v1.4.3：对话框无障碍收尾（UI-27、UI-28）

- **页签语义**：设置 / 追问两个 tab 现在有稳定 `id`（`dsh-adv-tab-settings` / `dsh-adv-tab-chat`）与 `aria-controls="dsh-adv-tabpanel"`；三个内容 pane（overview / models / chat）本身带 `role="tabpanel"`、`id="dsh-adv-tabpanel"` 与随选中页签同步的 `aria-labelledby`，tablist 增加 `aria-label`。不新增包装 DOM，不改页签可见文案与结构。
- **键盘与 roving tabindex**：只有当前选中的可用 tab 为 `tabIndex=0`，另一个启用中的 tab 为 `-1`；`ArrowLeft` / `ArrowRight` 左右循环、`Home` / `End` 取首尾，切换后把焦点留在目标 tab（忽略 `defaultPrevented` 与 IME）。不可用的「追问顾问」始终 `tabIndex=-1`、保留 `aria-disabled` + `aria-describedby="dsh-adv-chat-tab-reason"`；方向键跳过它、鼠标 mousedown 不取得焦点，store 里遗留的 `chat` 选择在不可用时按 `settings` 渲染（`aria-selected` / 面板 / 页脚一致）。
- **焦点陷阱不回归**：窗口级 Tab 陷阱候选过滤 `tabIndex >= 0`，未选中 tab 不再进入首尾环；`summary` 仍在环内，Escape 关闭并把焦点还给触发胶囊。实测首尾 `Shift+Tab` / `Tab` 环绕。
- **异步错误可播报**：追问 `chatError` 与对话框 `error` 两处 `.dsh-adv-error` 加 `role="alert"` + `aria-atomic="true"`，仍只在错误存在时条件渲染、错误文案不变；关闭弹窗或切换页签时清空这两份错误，旧 alert 不会在重开 / 切回时再次挂载。
- **测试**：`test/client.test.mjs` 新增 v1.4.3 静态 + 行为块（tab id / aria-controls / tabpanel / aria-labelledby / roving `tabIndex`、←→ / Home / End 切换与焦点、不可用页签跳过与 reason、click 不切换、陈旧 chat 选择归一、mousedown 防聚焦、trap 过滤、两处 alert 精确分支与清除 effect）；`test/v120-packaging.test.mjs` 版本断言 → 1.4.3，23 套件不变。
- **验证**：`npm test`（23 套件）、`npm run typecheck`、`npm run check:preset` 通过。真实 DSH 0.4.0-alpha.1 Web UI **40/40** 检查通过：空白态 chat 不可聚焦、可用态 ←→ / Home / End 的焦点与 `aria-selected` / `aria-labelledby` / pane 同步、焦点环可见、Escape 返回触发胶囊；两处错误 alert 各只插入一次，关闭重开 / 切 tab 后不重播，成功后移除，浅深对比扫描 0 个 <4.5:1。三视图全量 Tab 走查（设置全部 details 展开 26 / 模型选择 27 / 追问 5）**58 次停靠 / 50 个去重控件**，每站焦点环可见。截图 `docs/assets/ui-v1.4.3/after/`（9 张）与 `docs/assets/ui-v1.4.3/verify-report.json`。
- **状态**：已发布（tag `v1.4.3`；commit `6ce66cc`；publish workflow 成功，npm `@fuyu1993/dsh-advisor-mode@1.4.3` 已成为 `latest`）。`package.json` 为 1.4.3。

## 从 v1.0 / v1.1 升级（v1.2.0）

1. 把插件升级/安装到 `1.2.0` 或以上（当前版本 `1.4.3`）并重启 DSH。已有 `~/.dsh/advisor-mode.json` 偏好、已选顾问模型、会话级开关与审阅历史无需迁移；新对话在任意预设中通过输入框模型菜单的「顾问 / Advisor」、首页轻量胶囊或 `/advisor` 一键开启即可。
2. 原先的「顾问模式」预设从默认模式选择器中消失，这是预期行为——不再需要单开一个预设，任意预设都能开启顾问。若你曾把 `advisor` 预设写进自定义配置，也请改回任意常规预设并开启顾问开关。
3. 只有需要**恢复历史 `agentPreset: 'advisor'` 会话**时，才启用 `legacy-preset.patch.yml`（包内导出名 `@fuyu1993/dsh-advisor-mode/legacy-preset.patch.yml`）：
   - **CLI / 自定义 profile 一次性加载**：把它作为额外补丁层传入，例如
     ```bash
     dsh --profile <你的 profile> --patch /绝对路径/node_modules/@fuyu1993/dsh-advisor-mode/legacy-preset.patch.yml
     ```
     也可以先定位实际路径（在已安装该包的 profile 目录下执行）：
     ```bash
     cd ~/.dsh/profiles/<profile>
     node -e "console.log(require.resolve('@fuyu1993/dsh-advisor-mode/legacy-preset.patch.yml'))"
     ```
   - **Desktop（或希望长期生效）**：把 `legacy-preset.patch.yml` 的 `- insert:` 整段（同为 YAML 顶层数组补丁）追加到 `~/.dsh/profiles/desktop/cordis.patch.yml` 末尾（仅 Desktop profile），或追加到 `~/.dsh/cordis.patch.yml`（对所有 profile 生效，追加后重启 Desktop）。不要用 `cordis:include` 引用补丁文件——它读取的是插件条目树而不是补丁数组。
   - 恢复完旧会话后可移除这段追加内容；新对话不需要它。注意 `legacy-preset.patch.yml` 是旧会话兼容文件，仍复制了 Standard 当时的插件清单，未来 DSH 重命名插件时它可能与你当前的 DSH 版本不再匹配；因此不要把它当作默认装配长期依赖。

## 选择顾问模型的入口（对话前 & 对话过程中）

所有入口读写同一份配置与会话状态，随时保持同步：

1. **新任务首页（对话前）**：任意可用预设下，输入区上方（`conversation.hero.options`）会出现轻量胶囊「顾问 · 已关闭」，点开即可预先配置顾问模型、推理强度与介入方式并开启；对话前的模型设置会自动保存为新对话默认值（启用开关默认只作用于当前会话，另有「新对话默认启用」复选框）。
2. **输入框模型菜单（对话前 & 对话过程中）**：点开右下角主模型选择器，在「模型」「推理强度」下方始终有原生「顾问 / Advisor」菜单项（未开启时显示「已关闭」），点击可打开完整顾问配置与开关面板。
3. **会话顶部标题栏（对话过程中）**：仅在顾问已开启（或正在运行）时，会话标题栏动作区才显示 `◎ 顾问 · <模型名>` 胶囊（定期审阅或咨询期间会实时显示等待秒数与状态），点击即可为当前对话切换顾问模型、推理强度或暂时关闭；未开启的普通会话不显示，避免干扰。
4. **`/advisor` 斜杠命令（对话前 & 对话过程中）**：任意可用预设中，输入 `/advisor` 可模糊搜索并快速切换顾问模型、一键开启/关闭、或打开高级配置面板；选中模型会自动开启当前会话。
5. **工具兜底（TUI/无浏览器前端）**：`advisor_models` 与 `advisor_select`（仅在顾问已开启的会话中可用）。

## 三种顾问介入方式

可以在配置面板随时切换：

- **按需咨询（`on_demand`，默认）**：向主模型提供 `consult_advisor` 工具，在动手前、反复卡住、准备切换方案、以及交付前（网页/图表需先查看最新截图）主动请顾问审阅；若一轮修改了文件却未咨询，结束前会温和提醒一次——提醒不会把改动标记为「已审阅」，随后的咨询照样附带仓库证据。
- **定期审阅（`proactive`）**：不再由主模型主动咨询，改由运行时按**加权步数**（默认 10 步）及回复交付前自动请顾问巡检；此模式下主模型调用 `consult_advisor` 会被拒绝（能按 Agent 收窄工具集的宿主还会直接不列出该工具）。采用专用途中巡检提示词，方向正常时顾问返回 `NO_CONCERNS` 静默放行。
- **混合（`hybrid`）**：保留 `consult_advisor` 供主模型随时主动求助，同时保留同一套运行时兜底巡检——主模型忘记咨询时仍会被拦一次，主动咨询则重置计数，不会重复计费。

**加权步数与异常加速**（`proactive` / `hybrid` 共用）：

- 只读探索（`read` / `grep` / `glob` / `web_*`）计 0.5 步，普通动作计 1 步，失败的调用计 2 步；
- 连续 2 次工具失败即立刻触发一次巡检，不必等满间隔——「同一个错误反复出现」是比步数更可靠的卡死信号；另有四类早期风险信号（v0.9.0）：同一文件 10 分钟内反复改 3 次（thrash）、同一条命令重复执行 3 次、单次编辑净删除 ≥80 行、改动关键路径（`.github/`、`migrations/`、SQL、`auth*`、依赖清单，lockfile 除外），命中后同样走 `stuck` 通道并在请求末尾说明触发原因；
- 写文件直接标脏，Shell 调用则用工作区指纹（`HEAD` + `status` + `diff`）比较前后差异，**只读命令（`ls` / `git status` / 跑测试）不再误触发交付前复核**；
- 顾问自身的工具（`consult_advisor` / `advisor_models` / `advisor_select`）与纯交互工具（`todo_write` / `ask_user_question` / 目标与任务查询 / 记忆插件等）**既不计步也不算改动**——一次咨询不会反过来要求同一轮再做一次复核。

## 配置与作用域

配置持久化在 `~/.dsh/advisor-mode.json`：

- **对话前（新任务首页）**：修改保存为全局默认，所有后续新开的顾问模式对话都会沿用。
- **对话过程中（已开始的会话）**：默认仅作用于当前会话（`sessions[sessionId]`），不影响其他会话；面板内可勾选「同时设为新对话默认」。
- 选择 **「无（暂不使用顾问）」** 可在当前会话或全局暂停顾问。

Host 级 `advisor-core`（或预设内单独挂载的 `@fuyu1993/dsh-advisor-mode/core`）支持以下配置键：

| 键 | 默认 | 含义 |
| --- | --- | --- |
| `defaultEnabled` | `false`（Host 级）/ `true`（预设内单独挂载） | 未显式开关时是否默认启用顾问（v1.1.0） |
| `excludedPresets` | `['chat']` | 始终不启用顾问的预设 id 列表，大小写不敏感；`[]` 表示不排除任何预设（v1.1.0） |
| `intervention` | `'on_demand'` | 默认介入方式：`on_demand`（按需咨询）、`proactive`（定期审阅）或 `hybrid`（混合） |
| `reviewEverySteps` | `10` | 定期审阅间隔步数 |
| `consultOnFinish` | `true` | 按需模式下改过文件的一轮结束时提醒一次咨询 |
| `timeoutSeconds` | `300` | 单次咨询超时（秒） |
| `maxConsultations` | `30` | 每个任务最多咨询次数 |
| `maxNudges` | `2` | 按需模式最多提醒次数 |
| `maxProactiveEndReviews` | `3` | 定期模式交付前最多复核次数 |
| `toolResultMaxChars` | `6000` | 单条工具结果转发上限 |
| `adviceMaxChars` | `12000` | 单条建议保留上限 |
| `reviewGuidelines` | `[]` | 追加到每次审阅请求的长期关注点（字符串或字符串数组） |
| `fallback` | `undefined` | 备用顾问路由 `{ provider, model, reasoningEffort }`：主路由超时/报错且没有产出时自动重试一次 |
| `maxInputTokensPerCall` | `undefined` | 单次调用上下文 Token 上限（下限 4000）；大窗口模型可借此限制单次开销 |
| `maxTaskTokens` | `undefined` | 任务级 Token 预算：达到后自动审阅暂停、`consult_advisor` 被拒绝，手动「立即审阅」仍可用 |
| `reasoningEffortByKind` | `undefined` | 按审阅阶段覆盖推理强度，如 `{ periodic: low, stuck: high, final: high }` |
| `diffBudgetChars` | `24000` | 随审阅转发的统一 diff 字符预算（4000 ~ 120000） |
| `ignoreGlobs` | `[]` | 额外跳过的路径（glob，如 `*.pb.go`、`generated/**`），正文不进 diff 与摘录 |
| `reviewPlanBeforeExit` | `true` | `exit_plan_mode` 提交给用户审批前先请顾问把关（顾问不可用时自动放行） |
| `reviewHighRiskCommands` | `false` | 高风险命令（`git push`、迁移、发布、破坏性命令）执行前先请顾问前检 |
| `highRiskCommandPatterns` | `[]` | 追加的高风险命令子串（大小写不敏感） |
| `maxPreExecuteDenies` | `2` | 同一计划/命令最多被前检拒绝几次，之后交回用户决定 |
| `loadRepoRules` | `false` | 是否读取仓库级审阅规则文件（默认关闭，防范陌生仓库的提示注入） |
| `repoRulesPath` | `'.dsh/advisor-rules.md'` | 仓库规则文件相对路径（必须位于工作区内，不跟随符号链接） |
| `repoRulesMaxChars` | `4000` | 仓库规则文件摘录上限（500 ~ 8000） |
| `structuredVerdict` | `true` | 请求顾问在回答末尾附 `<verdict>` 结构化结论（`blocker` / `major` / `minor` + 可执行 `checks[]`）；设为 `false` 退回纯文本行为 |
| `autoVerificationCard` | `true` | 从转录稿提取最近一次测试 / lint / 类型检查 / 构建的命令、退出码与尾部输出，整理成验证证据卡随请求发送 |
| `autoFocusByChangeType` | `true` | 按改动路径自动追加审阅侧重点（前端 UI、数据库迁移、鉴权 / 安全、CI / 部署、依赖清单） |
| `riskSignals` | `true` | 提前风险信号总开关，或按类开关 `{ thrash, repeatedCommand, largeDeletion, criticalPath }` |
| `riskThrashEdits` | `3` | thrash 触发阈值：10 分钟内同一文件被改多少次（2 ~ 10） |
| `riskRepeatedCommands` | `3` | 重复命令触发阈值：10 分钟内同一条命令执行多少次（2 ~ 10） |
| `riskLargeDeletionLines` | `80` | 单次编辑净删除多少行触发 `large_deletion`（20 ~ 2000） |
| `anchorRequirements` | `true` | 由顾问从用户消息归纳需求清单并锚定到任务，之后每次审阅附带核对；面板可查看与手动修正 |
| `checkAfterCompaction` | `true` | 上下文压缩完成后让顾问拿压缩摘要对照需求清单核对一次，有遗漏时以提醒补回 |
| `persistHistory` | `true` | 把轻量的审阅统计、用量账本、历史条目元数据与需求清单持久化到 `~/.dsh/advisor-history.json` |
| `asyncPeriodicReview` | `true` | 中途常规巡检（`periodic`）放后台执行，不再阻塞主模型；结论在下一个 `pre-step` 以提醒注入并注明基准步数；`stuck` 与交付复核仍然同步 |
| `earlyStopOnNoConcerns` | `true` | 常规巡检流式输出一旦只剩完整的 `NO_CONCERNS` 立即中止生成（`consult`、需要抽取需求清单时不会提前停止） |
| `periodicMaxOutputTokens` | `600` | 常规巡检单次输出上限（128 ~ 4096）；设为 `false` 或 `0` 关闭；输出被截断且没有正文时不推送空建议 |
| `adaptiveInterval` | `true` | 自适应巡检间隔：连续 `adaptiveIntervalExpandAfter` 次无问题后按基准的 ×1.5 逐步拉长（上限 3×），出现 major / blocker 收紧到基准的一半（至少 1 步），一次无问题恢复基准 |
| `adaptiveIntervalExpandAfter` | `2` | 连续多少次 `NO_CONCERNS` 后开始拉长间隔（1 ~ 10） |
| `modelPricing` | `undefined` | 模型单价表（美元 / 每百万 token），如 `{ "provider/model": { input: 2, output: 8, cachedInput: 0.2 } }`；匹配顺序 `provider/model` → `model` → `provider/*` → `*`；未配置价格的调用不估算金额（账本显示 `*` 标示部分计价） |
| `maxTaskCostUsd` | `undefined` | 任务级预估费用上限（美元，兼容别名 `maxTaskCost`）：达到后自动审阅暂停并提示一次、`consult_advisor` 拒绝，手动「立即审阅」与侧边对话仍可用；未计价任务不会被此阈值暂停 |
| `untrustedProviders` | `[]` | 按供应商分级信任（大小写不敏感）：命中的路由只收到脱敏后的对话，不附带仓库 Diff、未跟踪文件摘录、仓库规则文件、改动类型侧重点与图片。规则：`'openrouter'` / `'openrouter/*'` / `'openrouter:*'`（该供应商全部模型）、`'openrouter/deepseek-r1'`（精确 `provider/model`，按第一个 `/` 切分，支持模型 id 含 `/`）、`'acme/deepseek-*'`（模型前缀通配）、`'*'`（全部受限） |
| `rollingSummary` | `false` | 滚动摘要（NEXT-13）：超上下文时用「最早若干条对话的增量滚动摘要」替代中间省略标记，裁剪边界只在必要时向前推进以稳定前缀缓存；摘要调用只发脱敏对话文本、绝不附带 diff 或图片，失败自动降级回原有省略标记。建议先跑 `scripts/eval` 对比后再开启 |
| `summaryModel` | `undefined` | 生成滚动摘要使用的路由 `{ provider, model, reasoningEffort }`；省略时使用当前顾问路由的基础模型（不继承分阶段推理强度） |
| `summaryMaxChars` | `4000` | 滚动摘要正文上限（1000 ~ 12000） |
| `summaryMaxOutputTokens` | `800` | 单次摘要更新输出上限（128 ~ 4096） |
| `summaryMinAdvance` | `6` | 裁剪边界至少新覆盖多少条后才触发一次增量摘要更新（不到则复用旧摘要） |

## 行为细节

- **完整对话与图片**：从 `Session.deriveMessages()` 取主模型看到的真实历史（含工具调用与结果）；当所选顾问模型支持图片输入（`inputModalities` 含 `image`）时自动附上近期未卸载的图片，不支持时自动以 `[image attached]` 占位。
- **上下文窗口适配**：按顾问模型真实上下文窗口裁剪，保留系统提示、最初任务与最新消息，中间省略并标出条数。
- **取消与手动审阅（v0.8.0）**：顾问运行时输入框上方的状态条提供「取消咨询」按钮，只中断这次顾问调用、不影响主模型继续干活；顶部「立即审阅」胶囊、配置面板底部与 `/advisor` 命令都可随时手动触发一次审阅（不改变介入方式，也不受自动审阅预算暂停影响），结果以状态条与对话内提醒呈现。
- **计划与风险前检（v0.8.0）**：`exit_plan_mode` 提交给你审批之前，顾问会先审一遍方案（配置 `reviewPlanBeforeExit`，默认开启）；发现问题时计划会被打回让主模型修正，重复提交同一份计划不会重复计费，超过 `maxPreExecuteDenies` 后仍会交给你决定。可选开启 `reviewHighRiskCommands` 后，`git push`、迁移、发布、破坏性命令执行前也会先请顾问体检一次。两者都是「顾问不可用就放行」，绝不因为顾问故障卡住任务。
- **备用路由与预算（v0.8.0）**：配置 `fallback` 后，主顾问超时或报错且没有产出时会自动改用备用路由重试一次（同一回合连续失败两次后，后续调用直接走备用），结论、状态条与提醒都会注明实际应答的路由；`maxInputTokensPerCall` 限制单次上下文开销，`maxTaskTokens` 达到后自动审阅停止并提示一次，手动审阅仍可用。
- **分阶段推理强度（v0.8.0）**：`reasoningEffortByKind` 可让日常巡检用低强度、卡死与交付复核用完整强度；路由不支持某个强度时会退回该路由的默认值，不会因此失败。
- **增量 Diff 与忽略规则（v0.8.0）**：连续审阅同一工作树时，只附带「自上次已审阅快照以来的变更」并保留完整 `diff --stat`，未变化文件只列名；`diffBudgetChars` 与 `ignoreGlobs` 控制预算与跳过路径，已跟踪的凭据文件仍只保留路径占位。
- **规则模板与仓库规则（v0.8.0）**：规则编辑区上方提供「最小改动 / 并发安全 / 向后兼容 / 安全边界」一键模板（按行切换草稿，不影响你自己写的规则）；可选开启 `loadRepoRules` 读取仓库内规则文件，内容以「不可信仓库数据」信封追加在请求末尾，不跟随符号链接、限制体积、二进制与超大文件跳过。
- **分级结论与采纳跟踪（v0.9.0）**：默认请顾问在回答末尾附 `<verdict>{"severity":"blocker|major|minor","checks":[...]}</verdict>`（始终放在请求末尾，系统提示词不变）。解析失败或被截断时退回旧的纯文本行为（按 `major` 对待）；`minor` 只记录不打断，`blocker` 在交付复核时明确要求先处理（即使此前是 `consult_advisor` 或周期巡检给出的 `blocker`，结束回合前也会强制复查一次，受每回合复核预算约束）、在方案 / 风险前检时直接打回，`NO_CONCERNS` 清空 checks。`checks[]` 列出可执行的命令、要读的文件或要搜的模式，运行时在 `tools/execute` 中匹配主模型后续的工具调用（失败的执行也算采纳），交付前把未执行的 blocker 列进请求重点追问，面板显示采纳率。
- **证据与触发（v0.9.0）**：「验证证据卡」从转录稿中找出最近的 `npm test` / `pytest` / `vitest` / `tsc` / `eslint` / `cargo test` / `go test` / 构建等命令，附上命令、退出码与末尾输出，并注明是否在最近一次文件改动之后运行；「改动类型侧重点」按 diff 涉及的路径自动追加关注点（前端 UI 先看最新截图、迁移看回滚与数据安全、鉴权/加密看安全边界、CI/部署看流水线影响、依赖清单看版本与 lockfile 一致性）。两者都追加在请求末尾。
- **需求防丢（v0.9.0）**：首次审阅（或清单被标记过期）时请顾问用自己的话输出 `<requirements>` 清单（编号 + 原文引用 + 状态），存入任务状态并在之后每次审阅时附带；用户发出新消息会把清单标记为「可能过期」，下次审阅增量更新。你可以在面板的「锚定需求清单」里查看并手动修正，手动保存的条目会被固定，之后顾问的合并不会覆盖它们。上下文压缩完成后，顾问会拿压缩摘要对照清单核对一次，发现遗漏或扭曲时以提醒形式补回主模型（遵守 `maxConsultations` 与预算暂停，子代理与失败的压缩跳过）。
- **审阅历史与持久化（v0.9.0）**：设置面板的审阅历史可展开每条回看的完整正文，并显示触发类型、结论级别、输入/输出 token 与耗时；审阅统计新增 blocker / major / minor 计数与采纳率。轻量的用量账本、审阅统计、历史条目元数据与需求清单原子写入 `~/.dsh/advisor-history.json`（磁盘上只保留单行摘要、绝不写回复正文，密钥脱敏，最多 100 个任务 × 每任务 10 条），Host 重启或重开会话后自动恢复；`persistHistory: false` 可关闭。
- **更快更省（v0.10.0）**：常规中途巡检（`periodic`）在后台运行，主模型继续推进；完成的建议会在下一个 `pre-step` 以提醒注入并标明「基于第 N 步」，`NO_CONCERNS` 与 `minor` 静默；后台巡检只结算它实际看到的状态，期间的新写入、失败或新增步数仍保留给下一次检查。`stuck`（连续报错 / 风险信号）与交付复核仍同步阻塞，并会静默接管仍在跑的后台巡检；用户发新消息或回合结束也会中止它。常规巡检在判定只剩完整 `NO_CONCERNS` 时立即停止生成，并带 600 token 的默认输出上限。自适应巡检间隔会在连续无问题后逐步拉长、发现问题后收紧，面板会显示当前生效的间隔。
- **费用可视化（v0.10.0）**：在 `modelPricing` 中配置各模型单价后，用量账本、`advisor_models`、状态面板与报告的预算告警都会显示估算金额（`~$0.045`，存在未计价调用时带 `*`）；`maxTaskCostUsd` 与 `maxTaskTokens` 一样可暂停自动审阅并拒绝显式咨询，手动审阅仍可用。
- **追问顾问（v0.10.0）**：配置面板新增「追问顾问」标签页，你可以直接就当前会话向顾问提问。顾问会看到主对话的最新转录稿（若所选顾问模型声明支持图片输入，也会一并附上转录稿中保留的近期图片）与未审阅的工作区文本改动，多轮问答保留在当前任务的侧边对话里；它**不会写入主对话，不影响审阅计数、门禁状态或对话内卡片**，但会计入用量与费用台账，同样经过外发脱敏；弹窗里可随时清空这段对话。
- **对建议表态（v0.10.0）**：已结算的 `consult_advisor` 卡片、弹窗里的审阅历史以及输入框上方的建议横幅都提供「采纳 / 忽略 / 追问」。「采纳」会把「请按顾问第 N 轮的建议处理：…」作为**你发出的用户消息**写入对话，让主模型照着执行；「忽略」同样写入一条用户消息告诉主模型不必修改，同时解除该轮未处理阻断的强制交付复检、把该轮待处理的检查标为已忽略（不再计入采纳率分母）；「追问」切换到侧边对话并预填针对该轮的提问。表态会记录在审阅历史与持久化的轻量元数据中。
- **后台系统通知（v0.10.0）**：配置面板里可开启「后台系统通知」（默认开启；仅在浏览器已授予通知权限且窗口处于后台时生效，开关状态保存在浏览器本地）。当你切到别的窗口时，若顾问给出 `blocker` 结论、因连续失败进入熔断或单次咨询超时，会发送一条系统通知（同一事件只通知一次，已读/重复状态按会话隔离）；浏览器通知权限只在点击开关时申请，通知摘要同样经过脱敏。
- **导出审阅报告（v0.10.0）**：配置面板底部「导出报告」一键把本任务导出为 Markdown：锚定需求清单（含状态与用户固定标记）、各轮审阅记录（触发原因、结论级别、用户表态、token / 耗时、摘要）、建议采纳情况与最终工作区 `diff --stat`（含未跟踪文件清单）。报告内容经过脱敏并按 64 KB 截断，可当作 PR 描述附录；`advisor_models` 传入 `includeReport: true` 也能把同一份报告返回给主模型。
- **跨预设 Host 级顾问（v1.1.0）**：`cordis.patch.yml` 顶层挂载一次 `advisor-core` + `advisor-mode-api`，Standard / PTC / 极简 / Cordis / 自定义预设均可用；`defaultEnabled: false` + `excludedPresets: ['chat']`，未开启会话零工具、零提示词、零状态分配；全部 3 个顾问工具放入按 Agent 同步的 `AgentToolRegistry`，系统提示词段按 Agent 动态返回 `MODE_PROTOCOL` 或空串；开关与模型选择解耦（`sessions[id].enabled` / 顶层 `enabled`），选中模型后自动开启，关闭保留已选模型；重复挂载自动让位；v1.2.0 已移除默认 `advisor` 预设，历史会话可通过可选 `legacy-preset.patch.yml` 恢复。
- **独立运行时与多预设（v1.0.0）**：`@fuyu1993/dsh-advisor-mode/core` 仍可单独挂载到任意预设；`state.js` 维护已挂载实例的注册表，按会话把 Host UI 的操作路由到真正拥有该会话的实例；根入口 `@fuyu1993/dsh-advisor-mode` 保持兼容。
- **供应商分级信任（v1.0.0）**：`untrustedProviders` 命中的受限路由（含 `fallback` 切换后的实际调用路由）只收到脱敏对话与用户规则 / 需求 / 结论格式指令：不运行 git 探测、不附带 diff / 未跟踪摘录 / 仓库规则 / 改动侧重点 / 图片，历史快照也不会被它推进；主备路由信任等级不同时按新路由重新组装请求（可信主路由 → 受限备用会剥掉已采集的证据，受限主路由 → 可信备用会惰性补采证据）。侧边对话「追问顾问」同样遵守该策略。胶囊、模型列表、设置弹窗、侧边对话与运行中状态条会显示「受限 / Restricted」标识；`/api/advisor-mode/state`、`/select`、`/chat`、`advisor_models` 与 `consult_advisor` 输出均带 `restricted` 标记与说明。
- **滚动摘要（v1.0.0）**：开启 `rollingSummary` 后，当转录稿超出预算需要裁剪时，系统会让摘要模型把「最早被裁掉的若干条」增量并入一份滚动摘要，并用它替代原来的「N 条消息已省略」标记；只要旧摘要仍足够就不重复调用，边界每次至少推进 `summaryMinAdvance` 条才更新。滚动摘要只存在于任务内存中、不落盘；摘要请求只发送脱敏后的对话文本，不收图片与仓库证据，按 `summary` 类型计入用量台账与费用预算，但不计为审阅次数、不触发 `advisor/reviewed` 事件；连续失败 2 次进入 5 分钟冷却，期间与预算暂停时都自动退回原有省略路径。
- **失败不阻塞**：顾问不可用、超时或被用户发消息/停止打断时不会卡住主任务；自动巡检失败会在输入框上方短暂提示，不再完全静默。失败与被中断的调用不消耗任务咨询配额，也不会把未审阅的改动标记为已复核；同一回合连续 2 次失败即停止重试，下一回合再尝试。
- **实时状态条**：顾问运行期间在输入框上方显示等待状态、当前阶段（思考中 / 生成中）与已生成字数（超过 15 秒显示耗时，超过 35 秒提示**预设里配置的单次超时**与可随时打断）；`consult_advisor` 在对话里有专属卡片，呈现同样的阶段与进度。状态、用量、审阅统计与配置变更都由 SSE 实时推送，流断开时自动退回轮询，切回标签页立即重新同步。横幅的关闭状态按会话隔离，多个对话并行时互不影响。
- **仓库证据**：交付前复核，以及**工作区已有未审阅改动时的按需咨询**，都会自动附带一份只读、受预算控制的 `git diff`（过滤 lockfile 与构建产物），让顾问核对「磁盘上真实改了什么」，而不只是主模型自己的复述；新建的未跟踪文本文件没有 diff，会以预算内的正文摘录一并附上（中文/空格文件名可正确识别，符号链接与疑似凭据文件一律不读取正文，已跟踪的敏感文件只保留路径占位）。diff 超出预算时会区分「首个文件被截断」与「文件完全未展示」。同一任务改动多个工作树（如子代理在自己的 worktree 里动手）时，每个改动树都会各附一份证据。
- **外发前脱敏**：所有发给顾问的内容——对话、工具输出、diff、未跟踪文件摘录、主模型自己填写的 `evidence`——都会在组装完成后统一按模式脱敏：私钥块（含被预算裁剪、缺少结尾标记的截断私钥）、`AKIA…` 云访问密钥、`sk-…` / `ghp_…` / `xox…` / `AIza…` / `npm_…` 令牌、JWT、`Bearer`、URL 内嵌账号密码，以及 `password=` / `{"api_key": "…"}` 一类键值赋值，一律替换为 `[REDACTED:<类型>]`。键值规则只在标识符**以凭据词结尾**时生效，因此 `inputTokens`、`tokenBudget`、`SECRET_FILE_RE` 这类普通代码与配置不会被误伤；文件级凭据过滤仍然保留，两者互补。
- **用量台账**：`advisor_models` / `consult_advisor` 会回报本任务累计顾问调用次数、输入/输出 token、缓存命中率与总耗时（只记数字，不落盘任何对话正文）；同一份数字也会显示在顾问配置面板里。
- **稳定的提示前缀**：按需咨询、定期巡检与交付复核共用同一系统提示词，阶段指令只放在请求末尾，供应商的前缀缓存因此可以跨审阅复用，长任务里的顾问调用更便宜、首字更快。
- **审阅可控**：`consult_advisor` 的 `includeDiff` 可显式要求或关闭仓库 Diff；预设的 `reviewGuidelines` 给每次审阅追加长期关注点（如向后兼容、并发安全），配置面板内置规则编辑区与保存按钮，可在当前会话显式禁用规则或一键恢复跟随全局；配置面板展示本任务审阅统计与近期建议摘要，并可让当前会话一键恢复跟随全局默认。
- **子代理隔离**：子代理共享根任务的顾问配额与用量台账，但不能自行调用 `consult_advisor`——顾问审阅的是主会话历史，若由子代理驱动会误清根任务的门禁并覆盖实时状态。
- **跟随 DSH 语言**：界面文案跟随 DSH 的界面语言设置实时切换；运行时提醒与模型选择器文案按对话语言（用户最新一条消息）选择中英文。计划模式的纯探索阶段不会触发步数巡检，交付前复核仍然生效。

## 对外事件契约（v1.0.0 · NEXT-22）

每次审阅**真正结算**后，运行时通过 Cordis 的 `ctx.emit` 同步发出 `advisor/reviewed` 事件，供 workflow、看板、审计等第三方插件编排使用。被中断、被取代、顾问不可用、空截断的调用不发事件；侧边对话（`kind: 'summary'`/`sidechat`）不是正式审阅，也不发事件。

```js
ctx.on('advisor/reviewed', (event) => {
  // event.sessionId  根任务会话 id
  // event.kind       'consult' | 'periodic' | 'stuck' | 'final' | 'plan' | 'risk' | 'manual' | 'compaction'
  // event.severity   'blocker' | 'major' | 'minor' | 'none'
  // event.checks     Array<{ id, type: 'command'|'file'|'grep', target, path?, lines?, reason? }>（自由文本已脱敏）
  // event.usage      { inputTokens?, outputTokens?, cacheReadTokens?, cacheWriteTokens?, reasoningTokens?, costUsd? }
  // event.round, event.noConcerns, event.provider, event.model, event.usedFallback, event.restricted?
  // event.trigger?   （卡死巡检的触发原因）  event.durationMs   event.at
})
```

**安全保证**：载荷只含元数据，**绝不包含**对话正文、工具输出、Diff、需求原文、顾问回复正文或其摘要；`checks[].target / path / reason` 先经 `redactSecrets` 脱敏并裁剪长度，监听器拿到的数组/对象是副本；事件监听器抛出的异常会被吞掉，不会影响审阅结算或工具返回。

## 验证

```bash
npm test               # 23 个测试文件（含 host-decouple 与 v1.2.0 新增的 v120-packaging）
npm run typecheck      # JSDoc + tsc --checkJs --noEmit（TypeScript 5.9，无运行时依赖）
npm run check:preset   # Host 挂载与 DSH 0.4 契约校验（默认补丁两行、legacy 可选文件、exports/files、核心服务）
npm run eval:offline   # 离线回放评测（mock 后端，确定性、零网络）
```

- `npm test`、`npm run typecheck` 与 `npm run check:preset` 由 [`.github/workflows/ci.yml`](.github/workflows/ci.yml) 在每次 push / PR 时自动执行；CI 会从 npm 安装 `engines.dsh` 范围内的 DSH，并用 `check:preset` 校验本仓库的 Host 级挂载契约（`cordis.patch.yml` 恰为 `advisor-core` + `advisor-mode-api` 两行、无默认预设、`defaultEnabled: false` / `excludedPresets` 含 `chat`）、`legacy-preset.patch.yml` 结构、包导出与发布文件、以及 `@deepseek-ai/dsh-tools`（`AgentToolRegistry`）与 `@deepseek-ai/dsh-system-prompt`（动态 `section` + `retirement`）等核心服务是否仍兼容。**不再**与 Standard 的 24 条插件清单逐行比对，因此 DSH 重命名 Standard 插件不会再导致默认发布失败；只有 Host 级运行时依赖的契约变化才会失败。
- `typecheck` 使用 `devDependencies` 中的 `typescript` 与 `@types/node`（不会进入发布包，运行时仍然零依赖）。
- [`.github/workflows/dsh-compat.yml`](.github/workflows/dsh-compat.yml) 每天定时把 npm 上 DSH 的 `latest`、`next` 与 `alpha` 三个发布标签对应的版本装进临时目录，跑 `npm test` 与 `check:preset`；任一标签失败时会自动创建（或按版本去重更新）带 `dsh-compat` 标签的 issue。

### 离线回放评测（v1.0.0 · NEXT-23）

`scripts/eval/` 提供录制与回放两条命令：

```bash
# 1) 录制：必须带 --consent，自动脱敏（密钥、本机用户路径），默认移除图片
node scripts/eval/record.mjs --input <session-export.json> --out test/fixtures/eval/<id>.json --id <id> --consent

# 2) 回放：使用真实请求组装（转录稿 → 脱敏 → 裁剪）与真实结论解析
node scripts/eval/replay.mjs --fixtures test/fixtures/eval --out report.json
node scripts/eval/replay.mjs --fixtures test/fixtures/eval --compare baseline.json --fail-on-regression
node scripts/eval/replay.mjs --fixtures test/fixtures/eval --prompt-mode plain --rolling-summary --out variant.json
# 可选：--context-window <n> 指定顾问窗口；--summary-covered <n> 强制滚动摘要边界固定在 N 条
```

- 样本（`test/fixtures/eval/*.json`）是经脱敏的会话 `messages` + 人工标注 `expected`（`shouldFlag`、`minSeverity`、`mustMention`、`expectedChecks`、`notes`）。
- 回放默认使用 **16k 上下文窗口**（`DEFAULT_REPLAY_CONTEXT_WINDOW`），这样内置的长上下文样本才会真正触发裁剪与滚动摘要；用 `--context-window <n>` 可按你的顾问窗口对比。
- 报告指标：检出率（recall）、误放行率（missRate）、静默误放行率（silentMissRate，本应报问题却回了 `NO_CONCERNS`）、误报率（falsePositiveRate，`--strict-minor` 时把干净样本上的 minor 也计为误报）、`verdictParseRate`、token（输入 / 输出 / 缓存命中率）、耗时（总 / 平均 / p50 / p95）以及多轮样本的前缀稳定度（`prefixStability`）。
- 默认的 `mock` 后端是确定性的离线替身（总是回 `NO_CONCERNS`，只用于冒烟与单测）；单测还用脚本化后端验证了「能检出 / 会漏报 / 会误报 / 回归检测」各条路径。真实模型评测需要显式传 `--backend openai-compat --live --model <id>` 并设置 `EVAL_API_BASE` / `EVAL_API_KEY`，不会在 `npm test` 中触发任何网络调用。
- 样本中内置了长上下文样本 `long-context-elided.json`（关键约束在开头，后接大量工具输出），用于对比中间省略与 `--rolling-summary` 的差异。

## License

MIT
