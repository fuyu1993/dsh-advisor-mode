# @fuyu1993/dsh-advisor-mode · 顾问模式

给 DSH 加一个**顾问模式**：它在**标准模式的全部工具与能力**之上，增加一个由你选择的**顾问模型**。主模型照常读代码、改文件、跑命令、做测试；顾问模型**没有工具、不能读文件、不能跑命令、不能修改任何东西**，只负责在关键节点审阅完整对话并给出纠偏建议，最终结果仍由主模型交付给你。

> 兼容性：本版本适配 **DSH 0.3.0-rc.1 及以上的 0.3.x**（已在 0.3.0-rc.1 / 0.3.0-rc.2 上验证，`package.json` 的 `engines.dsh` 为 `^0.3.0-rc.1`），0.2.x 会明确拒绝加载。适配内容见 [`docs/DETAIL.md`](docs/DETAIL.md) 与优化清单的 v0.7.2 一节；v0.7.3 的收口与安全改动（外发脱敏、逐会话横幅、CI 门禁）见优化清单的 v0.7.3 一节；v0.8.0 的模块拆分与基础控制力（取消与手动审阅、计划与风险前检、备用路由、Token 预算、分阶段推理强度、增量 Diff、规则模板与仓库规则）见优化清单的 v0.8.0 一节；v0.9.0 的审阅质量内核（分级结论与采纳跟踪、验证证据卡、改动类型侧重点、提前风险信号、锚定需求清单、压缩后核对、可展开的审阅历史与轻量持久化）见优化清单的 v0.9.0 一节；v0.10.0 的体验提速与人机交互（后台定期巡检与 `NO_CONCERNS` 早停、自适应巡检间隔、单价与费用预算、侧边对话「追问顾问」、建议卡片采纳 / 忽略 / 追问、后台系统通知、Markdown 审阅报告导出）见优化清单的 v0.10.0 一节；v1.0.0 的解耦开放与工程化（`@fuyu1993/dsh-advisor-mode/core` 独立运行时、`advisor/reviewed` 事件、供应商分级信任、JSDoc 类型检查与 DSH 兼容性矩阵、离线回放评测、滚动摘要）见优化清单的 v1.0.0 一节。

设计参考 MiniMax Code 的顾问（Advisor）模式：快模型干活、强模型把关，同时支持**按需咨询**、**定期审阅**与**混合**三种介入方式，并支持在**对话前**和**对话过程中**随时选择与切换顾问模型、推理强度和介入模式。

## 和标准模式的关系

- 预设 `advisor` 原样保留标准模式的全部 24 条插件清单（persona、文件/搜索/终端、计划模式、压缩、子代理、workflow、文档与办公、Cordis 自检、插件管理等），再追加 1 条顾问运行时插件 `@fuyu1993/dsh-advisor-mode/core`，**功能不减少**；该运行时也可单独挂载到任意其他预设（见下节）。
- 模式出现在模式选择器中，与标准、PTC、极简等并列。

## 在任何预设中启用顾问（v1.0.0 · NEXT-21）

运行时已拆成独立插件，不再绑定 `advisor` 预设。除内置的 `advisor` 预设外，任何预设（PTC、极简、自定义组合）只需在 `plugins:` 末尾追加一行即可获得完整顾问能力：

```yaml
- id: advisor
  name: '@fuyu1993/dsh-advisor-mode/core'
  config:
    intervention: hybrid      # 其余配置键与下方表格完全相同
```

- 内置 `advisor` 预设仍然保留，作为「Standard + 顾问」的一键组合；它挂载的也是同一个 `./core` 入口。
- 进程级的 Host UI 行（`hostUi: true`）只需在每个 Host 安装一次，与有多少个预设挂载了 core 无关；面板的 `/api/advisor-mode/state` 通过 DSH 的 `agentPresets.inspectCompositions()` 识别所有挂载了 core 的预设，并在 `advisorPresets` 中返回。
- 同一 Host 同时启用多个挂载了 core 的预设时，每个会话的取消、立即审阅、追问、表态与报告请求会路由到拥有该会话的运行时实例。

## 选择顾问模型的入口（对话前 & 对话过程中）

所有入口读写同一份配置与会话状态，随时保持同步：

1. **新任务首页（对话前）**：切到「顾问模式」后，模式选择器右侧会出现 `◎ 选择顾问模型` 胶囊，点开即可预先配置顾问模型、推理强度与介入方式；对话前的设置自动保存为新对话默认值。
2. **输入框模型菜单（对话前 & 对话过程中）**：点开右下角主模型选择器，在「模型」「推理强度」下方即有原生「顾问」菜单项，点击可打开完整顾问配置面板。
3. **会话顶部标题栏（对话过程中）**：会话标题栏动作区右侧模式徽标旁会固定显示 `◎ 顾问 · <模型名>` 胶囊（定期审阅或咨询期间会实时显示等待秒数与状态），点击即可为当前对话切换顾问模型、推理强度或暂时设为「无」（可勾选「同时设为新对话默认」）。
4. **`/advisor` 斜杠命令（对话前 & 对话过程中）**：输入框输入 `/advisor` 可模糊搜索并快速切换顾问模型、关闭顾问（无），或一键打开高级配置面板。
5. **工具兜底（TUI/无浏览器前端）**：`advisor_models` 与 `advisor_select`。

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

预设里的 `@fuyu1993/dsh-advisor-mode` 条目支持：

| 键 | 默认 | 含义 |
| --- | --- | --- |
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
- **独立运行时与多预设（v1.0.0）**：`@fuyu1993/dsh-advisor-mode/core` 可单独挂载到任意预设；`state.js` 维护已挂载实例的注册表，按会话把 Host UI 的操作路由到真正拥有该会话的实例；根入口 `@fuyu1993/dsh-advisor-mode` 保持兼容。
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
npm test               # 21 个测试文件（含 v1.0.0 新增 core-events / trust / summary / eval / client-v100）
npm run typecheck      # JSDoc + tsc --checkJs --noEmit（TypeScript 5.9，无运行时依赖）
npm run check:preset   # 对照本机 DSH 的 Standard 预设核对工具清单并检查每个包可解析
npm run eval:offline   # 离线回放评测（mock 后端，确定性、零网络）
```

- `npm test`、`npm run typecheck` 与 `npm run check:preset` 由 [`.github/workflows/ci.yml`](.github/workflows/ci.yml) 在每次 push / PR 时自动执行；CI 会从 npm 安装 `engines.dsh` 范围内的 DSH，再用它的 Standard 预设核对本仓库的 `cordis.patch.yml`，因此宿主重命名或移除插件时会在 CI 先行失败，而不是等到用户会话里才暴露。
- `typecheck` 使用 `devDependencies` 中的 `typescript` 与 `@types/node`（不会进入发布包，运行时仍然零依赖）。
- [`.github/workflows/dsh-compat.yml`](.github/workflows/dsh-compat.yml) 每天定时把 npm 上 DSH 的 `latest` 与 `next` 两个发布标签对应的版本装进临时目录，跑 `npm test` 与 `check:preset`；任一标签失败时会自动创建（或按版本去重更新）带 `dsh-compat` 标签的 issue。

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
