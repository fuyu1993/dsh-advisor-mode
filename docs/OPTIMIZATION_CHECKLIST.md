# @fuyu1993/dsh-advisor-mode 优化清单

> 基线版本：`v0.7.0`（`bfeaabc`，历史基线 `v0.5.0` / `161b1de`）  
> 最近更新：2026-12-14  
> 进度：**已完成 `P0-1 ~ P0-5`（v0.5.1）、`P1-1 ~ P1-4`（v0.6.0）、`P2-1 ~ P2-4`（v0.7.0）、`FIX-1 ~ FIX-7`（v0.7.1）、`ADAPT-1 ~ ADAPT-4`（v0.7.2）；待办 `OPT-1 ~ OPT-8`、`P3-1 ~ P3-2`、`FEAT-1 ~ FEAT-8`**

---

## v0.5.1 · P0 缺陷修复与稳定性

- [x] **P0-1 修复 `stuck` 提前巡检提示词恒为 `0 consecutive tool calls have failed`**（v0.5.1）
  - **位置**：[`index.js`](../index.js#L1726-L1734)
  - **问题**：第 1729 行先执行了 `state.errorStreak = 0`，第 1733 行再将 `${state.errorStreak}` 拼入提示词，导致顾问收到的连续失败次数永远是 `0`。
  - **方案**：清零前用局部变量保存 `failedStreak`，拼入提示词后再清零；补充单元测试覆盖。

- [x] **P0-2 修复 `on_demand` 触发交付提醒后 `consult_advisor` 丢失仓库 Diff**（v0.5.1）
  - **位置**：[`index.js`](../index.js#L1565)、[`index.js`](../index.js#L1837-L1842)
  - **问题**：`turn-stopping` 发送 nudge 提醒时立刻将 `state.dirty = false`；主模型随后听从提醒调用 `consult_advisor`，`withEvidence: state.dirty === true` 变为 `false`，导致交付前复核缺失 `git diff`。
  - **方案**：区分「是否已提醒」与「工作区是否存在未审阅改动」（或在 `args.evidence !== undefined` 时同样触发仓库证据采集）；补充端到端回归测试。

- [x] **P0-3 修复顾问不可用 / 被用户打断时的配额与脏状态误清空**（v0.5.1）
  - **位置**：[`index.js`](../index.js#L1062-L1088)、[`index.js`](../index.js#L1793-L1796)
  - **问题**：
    - `executeReview` 在判断 `unavailable` 之前就递增了 `state.consultations` 并清空 `dirty`、`stepsSinceReview`、`stepsSinceEndCheck`，网络故障会消耗任务咨询配额并跳过未审阅改动。
    - `turn-stopping` 在调用 `executeReview` 前清空了 `dirty` 并递增 `proactiveEndReviewsInTurn`，若用户中途打断会丢失脏状态。
  - **方案**：仅在审阅成功返回结论或 `NO_CONCERNS` 时消耗配额与重置状态；`unavailable` / `interrupted` 不扣配额、不清空未审阅状态（由 `lastUnavailable` 防重复触发）。

- [x] **P0-4 补全仓库证据盲区（未跟踪新文件内容 & 无首 commit 暂存区）**（v0.5.1）
  - **位置**：[`index.js`](../index.js#L789-L818)
  - **问题**：
    - `git diff HEAD` 仅覆盖已跟踪文件，新建的 untracked 源码文件只列文件名不给内容。
    - `head === undefined`（`git init` 尚未提交首 commit）时，`collectRepositoryEvidence` 只执行了 `git diff`，遗漏 `git diff --cached`。
  - **方案**：`head === undefined` 时合并 `--cached` 差异；对非二进制且体积受控的新增未跟踪文件做预算内摘录。
  - **实现补充**：摘录上限 12 个文件 / 每个 4,000 字符 / 单文件 256 KB，跳过二进制与 `.env`、`*.pem`、`id_rsa` 等疑似凭据文件。

- [x] **P0-5 修复 `AdvisorLiveDock` 结果横幅不按时自动消失 & 不可用横幅不可关闭**（v0.5.1）
  - **位置**：[`client.js`](../client.js#L1073-L1126)
  - **问题**：`setInterval` 仅在 `running === true` 时运行，变为 `no_concerns`（15s TTL）或 `unavailable`（20s TTL）后不会主动触发重渲染，横幅会滞留到下次无关状态更新；且 `unavailable` 横幅缺少手动关闭按钮。
  - **方案**：根据剩余 TTL 安排一次性 `setTimeout` 触发重渲染；为 `unavailable` 横幅补上关闭按钮 `×`。

---

## v0.6.0 · P1 成本、性能与前端通信

- [x] **P1-1 优化顾问调用的 Prompt Prefix Cache 命中率**
  - **位置**：[`index.js`](../index.js#L142-L161)、[`index.js`](../index.js#L932-L938)
  - **问题**：`proactive` / `hybrid` 在中途巡检与交付复核间切换不同的系统提示词，破坏供应商的前缀缓存；且单条拼接大消息在裁剪变化时会导致全量缓存失效。
  - **方案**：统一稳定的系统提示词，将「中途巡检 / 交付复核」阶段指令放到末尾请求块；保持未裁剪时的历史消息前缀稳定，提升多轮审阅缓存命中率。

- [x] **P1-2 前端组件挂载与订阅收口**
  - **位置**：[`client.js`](../client.js#L607-L664)、[`client.js`](../client.js#L1144)
  - **问题**：
    - `useAdvisorSession` 挂载时无条件调用 `store.load(sessionId, false)`（默认拉全量 `providers`），已结算的 `AdvisorToolView` 卡片和 3 个关闭态的 `AdvisorDialogHost` 仍会触发全量拉取。
    - `sessions.list.subscribe` 仍按组件实例重复挂载。
  - **方案**：已结算卡片与未打开弹窗跳过全量目录拉取；将 `sessions.list.subscribe` 提升至 `createStore` 单例按会话复用。

- [x] **P1-3 完善 SSE 断连降级、标签页恢复同步与全量实时推送**
  - **位置**：[`client.js`](../client.js#L396-L482)、[`ui.js`](../ui.js#L287-L331)、[`state.js`](../state.js#L238-L301)
  - **问题**：`EventSource` 断连时 `eventSources.has(key)` 仍为 `true`，不会切回 2s 快速轮询；页面切回可见时不主动补拉；SSE 只推 `live`，不推 `usage` 与配置变更。
  - **方案**：监听 `onopen`/`onerror` 动态切换轮询间隔；监听 `visibilitychange` 恢复可见时立即同步；SSE 同步推送 `usage` 更新与模型/模式切换事件。

- [x] **P1-4 后端热路径优化与偏好写盘序列化**
  - **位置**：[`ui.js`](../ui.js#L106-L132)、[`ui.js`](../ui.js#L261)、[`index.js`](../index.js#L834-L859)、[`state.js`](../state.js#L36-L42)、[`state.js`](../state.js#L177-L216)
  - **方案**：
    - `/api/advisor-mode/state` 复用带 `mtimeMs + size` 校验的内存偏好缓存，避免每次轮询同步读盘。
    - `inspectSession` 改为倒序扫描 `snapshotEvents()`，命中最新 `preset`、`mainModel` 且确认非空即提前终止。
    - `workspaceFingerprint` 改为 `spawn` 流式计算 SHA-256，避免大 diff 缓冲峰值与误触 `maxBuffer`。
    - 为 `writeAdvisorPreference` 增加进程内串行队列，避免并发 POST 产生丢更新竞态。
  - **实现补充**：`writeAdvisorPreference` 全程同步读改写（`writeFileSync` + `renameSync`），进程内不会交错；跨进程写由原子 rename 兜底，故不需要额外队列。

---

## v0.7.0 · P2 交互体验与审阅能力

- [x] **P2-1 思考型模型推理阶段进度反馈 & 卡片进度对齐**
  - **位置**：[`index.js`](../index.js#L939-L953)、[`client.js`](../client.js#L1167-L1182)
  - **方案**：监听 reasoning/thinking 流块，在 live 状态中区分 `thinking` / `writing` 阶段与进度；让 `AdvisorToolView` 运行中卡片同步显示生成进度，与 Dock 一致。

- [x] **P2-2 设置面板交互与信息展示补齐**
  - **位置**：[`client.js`](../client.js#L718-L987)、[`client.js`](../client.js#L1030)、[`ui.js`](../ui.js#L119-L123)
  - **方案**：
    - 推理强度列表增加「默认」选项（复用已定义的 `copy.effortDefault`），支持清除自定义 `reasoningEffort`。
    - 巡检间隔增加自定义数字输入框（范围 1~100）。
    - 会话级覆盖态提供一键「恢复跟随全局默认」按钮。
    - 同模型检测扩展为 `provider + model` 联合判断，并监听 `model/selection` 事件实时刷新。
    - 搜索框支持 `↑`/`↓`/`Enter` 键盘选择；`AdvisorPill` 的 `title` 悬浮展示当前模型、模式与任务累计用量。

- [x] **P2-3 多语言对齐 DSH 应用语言设置**
  - **位置**：[`client.js`](../client.js#L25)、[`index.js`](../index.js#L1293-L1295)、[`index.js`](../index.js#L1761)、[`index.js`](../index.js#L1828)、[`index.js`](../index.js#L1841)
  - **方案**：前端接入 `@deepseek-ai/dsh-client-locale` 跟随 DSH 界面语言（而非仅依赖 `navigator.language`）；后端 notice 摘要与提问文案按对话语言自适应。

- [x] **P2-4 审阅可控性与可观测性增强**
  - **位置**：[`index.js`](../index.js#L688-L698)、[`index.js`](../index.js#L1484-L1566)、[`client.js`](../client.js#L880-L884)
  - **方案**：
    - `consult_advisor` 增加可选 `includeDiff: boolean` 参数，允许主模型在方案咨询或特定场景显式控制是否附带仓库 Diff。
    - 支持配置自定义审阅关注规则（如并发安全、向后兼容、性能等）。
    - 设置面板增加本任务审阅统计（总次数 / 无问题次数 / 提出建议次数）及近期建议折叠回看。
    - 与 Plan Mode 协同：计划模式纯探索阶段降低中途打断，优先在 `exit_plan_mode` 前把关方案。
    - 修正 `fitTranscript` 在多处省略间隙下的分段计数，并计入 Pass 2 丢弃的 assistant 条数。
  - **实现补充**：`includeDiff` 参数可强制/关闭仓库 Diff；`reviewGuidelines` 预设项追加到每次请求末尾（保持系统提示词稳定）；审阅统计与近期建议经共享注册表 + SSE 送达弹窗；计划模式经 `ctx.get('planMode')` 识别，仅抑制步数巡检、保留失败连击与交付复核；省略提示改为按间隙计数并单列 Pass 2 丢弃数。

---

## v0.7.1 · 缺陷修复与边界隐患

- [x] **FIX-1 修复弹窗审阅统计「无问题」次数显示 `undefined`**（v0.7.1）
  - **位置**：[`client.js`](../client.js#L1175)、[`index.js`](../index.js#L430)、[`index.js`](../index.js#L1357)、[`test/ui.test.mjs`](../test/ui.test.mjs#L326)、[`test/client.test.mjs`](../test/client.test.mjs#L45)
  - **问题**：运行时写入字段为 `noConcerns`，但前端模板读取的是 `state.reviews.concerns`；两处测试 fixture 也误用 `concerns`，导致单测未发现。
  - **方案**：将前端读取字段统一为 `state.reviews.noConcerns`，同步修正测试 fixture 并补充端到端字段契约断言。

- [x] **FIX-2 补齐 `reviewGuidelines` 前端编辑 UI 与会话级显式清空语义**（v0.7.1）
  - **位置**：[`client.js`](../client.js#L84-L87)、[`client.js`](../client.js#L155-L158)、[`client.js`](../client.js#L222-L224)、[`client.js`](../client.js#L889-L1316)、[`index.js`](../index.js#L1417-L1452)、[`state.js`](../state.js#L215-L217)、[`state.js`](../state.js#L242-L246)
  - **问题**：`reviewGuidelines` 的后端存储、API、prompt 注入及前端文案/样式均已存在，但 `AdvisorDialogHost` 未渲染输入框与保存按钮，`advisor_select` 工具也未暴露该参数；此外，会话级提交空字符串会删除字段并回退继承全局规则，无法在单会话中显式关闭。
  - **方案**：在 `AdvisorDialogHost` 中接入规则编辑区与保存交互（同步草稿状态与 `已启用` 标识），按需在 `advisor_select` 暴露可选 `reviewGuidelines` 参数；参考 `selection: null` 明确「继承全局」与「本会话清空/禁用」的存储语义。
  - **实现补充**：会话条目用 `reviewGuidelines: ""` 表示「本会话显式禁用」，`reviewGuidelines: null`（HTTP/UI）表示「删除该字段、恢复继承」；状态接口新增 `reviewGuidelinesDisabled` 与 `reviewGuidelinesScope`（`session` / `global` / `config` / `none`）；`advisor_select` 新增可选 `reviewGuidelines` 参数（空字符串即禁用当前作用域）。「同时设为默认」时 `null` 不会删除被继承的全局规则，`""` 会同时清掉全局回退并移除会话禁用标记，避免会话被永久卡在禁用态。

- [x] **FIX-3 切换或通过 Web UI 重新启用顾问后重置 `declined` 与熔断计数**（v0.7.1）
  - **位置**：[`index.js`](../index.js#L1510)、[`index.js`](../index.js#L1576)、[`index.js`](../index.js#L1584)、[`index.js`](../index.js#L1615)、[`index.js`](../index.js#L1814)、[`index.js`](../index.js#L1995-L1996)、[`index.js`](../index.js#L2069)、[`index.js`](../index.js#L2071-L2079)
  - **问题**：
    - `taskState.declined` 仅在 `advisor_select` 成功选型时清零；若用户跳过选择器或执行 `clear: true` 后改为在 Web 弹窗或 `/advisor` 启用模型，自动巡检与交付复核仍持续跳过。
    - `consecutiveFailures` / `lastUnavailable` 仅在新回合 `agent/turn-stopping` 时重置；用户同回合切换至另一健康模型后仍被熔断拦住。
  - **方案**：在任务状态中记录上次生效的 `provider/model` 路由键，检测到有效路由变更时自动清零 `declined`、`consecutiveFailures` 与 `lastUnavailable`。
  - **实现补充**：任务状态新增 `lastRouteKey`；`effectiveFor` 用 `resolved.selection` 区分 `none`（显式关闭）与 `unset`（未选择），仅在路由**确实变化**且新路由可用时清零 `declined`、熔断计数与 `lastUnavailable`；`advisor_select({ clear: true })` 成功落盘后同步记录 `lastRouteKey = none`，因此「清空后立即用同一模型重新启用」也算一次真实切换。

- [x] **FIX-4 消除子代理调用 `consult_advisor` 对根会话状态的误操作**（v0.7.1）
  - **位置**：[`index.js`](../index.js#L1223-L1224)、[`index.js`](../index.js#L1236)、[`index.js`](../index.js#L1249)、[`index.js`](../index.js#L1346-L1353)、[`index.js`](../index.js#L1896)
  - **问题**：`consult_advisor` 的 `when` 守卫未排除子代理；子代理调用时会基于自身会话历史审阅，却在结算时清空根会话的 `dirty`、`errorStreak`、`stepsSinceReview`、`stepsSinceEndCheck` 并覆盖根会话 `liveStatus`。
  - **方案**：仅让子代理共享根会话配额与用量账本，隔离各自门禁与实时状态；或直接在 `when` 条件中对子代理隐藏 `consult_advisor`。
  - **实现补充**：采用后者——`consult_advisor` 的 `when` 守卫对子代理（`header.parentSession` 存在）直接隐藏，子代理不再能驱动根会话门禁。

- [x] **FIX-5 补全自动复核计数回滚与 `advisor_models` 用量文本输出**（v0.7.1）
  - **位置**：[`index.js`](../index.js#L1677-L1699)、[`index.js`](../index.js#L1751)、[`index.js`](../index.js#L2014-L2018)、[`index.js`](../index.js#L2086)
  - **问题**：
    - `agent/turn-stopping` 在 `await executeReview(...)` 前递增了 `state.proactiveEndReviewsInTurn`，调用被用户打断或不可用时仍会消耗本回合次数；`agent/pre-step` 的 `stepsSinceReview` / `errorStreak` 也存在提前清零。
    - `advisor_models` 返回对象包含 `spend`，但 `output.render` 未渲染该行，主模型看不到累计用量。
  - **方案**：`proactiveEndReviewsInTurn` 改为审阅返回有效结果后再递增（并明确中途巡检被打断时的计数保留/退避策略）；在 `advisor_models.output.render` 中追加 `value.spend` 输出。
  - **实现补充**：`proactiveEndReviewsInTurn` 仅在 `!interrupted && !unavailable`（拿到结论）后递增；中途巡检不再在 `await` 前清零 `stepsSinceReview` / `errorStreak`，失败或被打断时保留计数由下一步重试，连续 2 次失败仍由熔断退避。

- [x] **FIX-6 修复 Git 证据采集的路径转义、符号链接与已跟踪敏感文件过滤**（v0.7.1）
  - **位置**：[`index.js`](../index.js#L139)、[`index.js`](../index.js#L914-L944)、[`index.js`](../index.js#L958-L966)、[`index.js`](../index.js#L1000)
  - **问题**：
    - `git status --porcelain -uall` 未启用 `-c core.quotepath=false` 与 `-z`，且 `collectUntrackedExcerpts` 未去除引号或反转义，含中文/空格的新增未跟踪文件会静默跳过。
    - 未用 `lstatSync` 过滤符号链接，可能读取指向工作区外的文件。
    - `SECRET_FILE_RE` 仅过滤未跟踪文件摘录，未覆盖 `prioritizeDiff` 中的已跟踪 diff（如 `.npmrc`、`secrets.yaml`）。
    - `prioritizeDiff` 在首个文件超出预算时，既加入截断后的 `kept` 又列入 `omitted`（提示 `not shown`）。
  - **方案**：改用 `-c core.quotepath=false status --porcelain -uall -z` 解析路径，跳过符号链接；在 `prioritizeDiff` 中对命中 `SECRET_FILE_RE` 的文件隐藏 diff 正文仅保留路径占位提示；首文件截断时与完全省略的文件分开标注。
  - **实现补充**：新增 `parseStatusEntries` 解析 NUL 分隔状态（含 rename/copy 的原始路径字段）；未跟踪摘录改用 `lstatSync` 识别符号链接；`git diff` 同样传入 `-c core.quotepath=false`，`prioritizeDiff` 无论是否超预算都会检查 `diff --git` 头、rename/copy 行与 `---`/`+++` 路径的**两侧**，命中敏感文件只保留路径占位；截断提示区分为 `first file clipped` 与 `not shown` 两类。未跟踪仓库合并 `git diff` 与 `git diff --cached` 时过滤空串，避免空白段被误算成「首个文件」。

- [x] **FIX-7 区分转录稿中的 `notice` 消息与真实用户需求**（v0.7.1）
  - **位置**：[`index.js`](../index.js#L668-L676)、[`index.js`](../index.js#L845)
  - **问题**：注入的周期审阅与提醒消息虽然带 `notice: true`，但在转录稿里仍标注为 `[user]`，且 `fitTranscript` 兜底裁剪循环仅保护 `entry.role !== 'user'`，未排除 `entry.notice === true`。
  - **方案**：将 `notice` 条目渲染为 `[runtime notice]`，并在兜底裁剪时允许优先丢弃 `entry.notice === true` 的旧提醒，避免顾问误将其当作用户需求。
  - **实现补充**：转录稿标签改为 `[runtime notice]`；`fitTranscript` 兜底循环先丢弃旧 notice，再回退到其他非用户条目。

---

## v0.7.2 · DSH 0.3.0-rc.1 适配

适配目标：本机 Desktop 运行的 DSH **0.3.0-rc.1**（npm `next` 标签）。逐条对照该版本 `docs/upgrade-guide` 与安装包源码后修改如下。

- [x] **ADAPT-1 preset 工具清单跟随 Standard 漂移**（v0.7.2）
  - **位置**：[`cordis.patch.yml`](../cordis.patch.yml)
  - **问题**：`@deepseek-ai/dsh-tool-office` 在 DSH 0.2.3-alpha.2 已改名为 `@deepseek-ai/dsh-tool-document`（工具改为 `document_*`），0.3.0-rc.1 不再提供旧包；Standard 同时新增了 `tool-cordis`（`cordis_inspect`）。旧清单会让 preset 行指向不存在的包。
  - **方案**：`tool-office` 行改为 `tool-document`，补入 `tool-cordis`，并把 `tool-fs` 的 `applyPatch: false` 去掉——0.2.3-alpha.2 起 `apply_patch` 默认跟随 `edit`，Standard 现在提供该工具，顾问模式要与之保持一致。

- [x] **ADAPT-2 条件工具注册接口已删除**（v0.7.2）
  - **位置**：[`index.js`](../index.js)
  - **问题**：`ctx.tools.register(tool, { when })` 与 `ResolvedToolSet` 在 0.2.3-alpha.2 被移除，第二参数被静默忽略，`proactive` 模式与子代理不再真正隐藏 `consult_advisor`。
  - **方案**：改用 `@deepseek-ai/dsh-tools/pipeline` 的 `AgentToolRegistry`，按 Agent 的介入方式增减工具（`agent/created`、`agent/pre-step`、`advisor_select` 后刷新）；该包在宿主内解析不到时保留普通注册，并由执行期守卫拒绝子代理与 `proactive` 调用，行为在两种宿主上一致。导出 `consultationOffered()` 便于单测。

- [x] **ADAPT-3 新增 `document_*` 工具计入写文件**（v0.7.2）
  - **位置**：[`index.js`](../index.js) 的 `FILE_MUTATING_TOOLS`
  - **问题**：`document_render` / `document_convert` / `document_recalculate` 会写输出文件，旧集合只列了从未存在的 `office_write` / `office_edit`，这类调用不会被标记为「有未审阅改动」。
  - **方案**：补入 `document_*`，并保留 `office_*` 旧名以兼容历史会话。

- [x] **ADAPT-4 声明 DSH 版本并同步客户端依赖写法**（v0.7.2）
  - **位置**：[`package.json`](../package.json)
  - **方案**：新增 `engines.dsh: "^0.3.0-rc.1"`（0.2.x 明确拒绝加载）；`dsh.client.inject` 中过期的 `slots` 改为 `@deepseek-ai/dsh-client-ui-slots`（0.2.3-alpha.2 起 ui-slots 为 `immediately` 动态插件包）。

- [x] **P3-3（部分）补齐 `cordis.patch.yml` 漂移检查**（v0.7.2）
  - **位置**：[`scripts/check-preset.mjs`](../scripts/check-preset.mjs)
  - **方案**：`npm run check:preset` 对照本机 DSH 的 `standard.patch.yml` 核对行 id 与包名，并逐个 `require.resolve` 校验包存在；Desktop 装在 `app.asar` 内，脚本通过 `DSH_NODE_EXECUTABLE` + `ELECTRON_RUN_AS_NODE=1` 以 asar 感知的运行时执行。GitHub Actions 工作流仍未添加。

---

## 待排期 · 性能、缓存与交互体验优化（OPT-1 ~ OPT-8）

- [ ] **OPT-1 修正「跟随全局默认」按钮显示条件**
  - **位置**：[`client.js`](../client.js#L1079)、[`ui.js`](../ui.js#L300)
  - **问题**：按钮当前判断 `state.selectionScope === 'session'`，当会话仅覆盖了介入方式、步数间隔或审阅规则而未单独改模型时不显示。
  - **方案**：改用后端已返回的 `state.hasSessionOverride === true`。

- [ ] **OPT-2 消除设置弹窗首次打开前的空态闪烁**
  - **位置**：[`client.js`](../client.js#L1229-L1232)
  - **问题**：若 lite 轮询（`providers=0`）先于全量目录拉取完成，`state.ready` 已为 `true` 而 `state.providers` 仍为 `undefined`，弹窗会短暂显示「没有可用的模型路由」。
  - **方案**：加载态判断改为 `!state.ready || state.providers === undefined`。

- [ ] **OPT-3 清理前端 `locale` 重复订阅并复用 `formatLiveProgress`**
  - **位置**：[`client.js`](../client.js#L327-L339)、[`client.js`](../client.js#L591-L625)、[`client.js`](../client.js#L1444-L1448)、[`client.js`](../client.js#L1538-L1542)、[`client.js`](../client.js#L1610-L1621)
  - **问题**：`createStore` 与 `apply` 重复订阅了 `locale` 服务；`formatLiveProgress` 已定义却未被复用，`AdvisorLiveDock` 与 `AdvisorToolView` 内联分支在 `thinking` 且 `reasoning === 0` 时漏显阶段文案。
  - **方案**：统一使用 `store.bindLocale`；让 Dock 与运行中工具卡片复用 `formatLiveProgress`。

- [ ] **OPT-4 优化 `remote.$on` 事件监听**
  - **位置**：[`client.js`](../client.js#L1624-L1631)
  - **问题**：监听 `agent-preset/selected` 时默认触发全量 `store.load`（含 `providers`）；且未监听 `model/selection`，切换主模型后同模型提醒需等待下一次同步。
  - **方案**：预设切换改为 `store.load(sessionId, false, false)`，并补充 `model/selection` 监听触发 lite 刷新。

- [ ] **OPT-5 按 `sessionId` 隔离横幅关闭状态并联动超时提示文案**
  - **位置**：[`client.js`](../client.js#L69)、[`client.js`](../client.js#L140)、[`client.js`](../client.js#L377)
  - **问题**：`dismissedNoConcernsAt` 为全局单值，多会话并行时关闭一个横幅会影响其他会话；Dock 中「最长 5 分钟 / up to 5 min」为硬编码，未反映配置的 `timeoutSeconds`。
  - **方案**：改为 `Map<sessionId, number>` 记录关闭时间戳；通过 `runtimeDefaults` 与 `/api/advisor-mode/state` 下发 `timeoutSeconds` 动态格式化提示。

- [ ] **OPT-6 为模型搜索键盘导航补充可视区跟随滚动**
  - **位置**：[`client.js`](../client.js#L1197-L1209)
  - **问题**：模型列表较长时，通过 `↑`/`↓` 移动高亮行不会自动滚动到视野内。
  - **方案**：高亮项变更时对目标行执行 `scrollIntoView({ block: 'nearest' })`。

- [ ] **OPT-7 并行化 `describeRoute` 与仓库证据采集并补充超时/缓存**
  - **位置**：[`index.js`](../index.js#L1243-L1257)
  - **问题**：每次审阅都会串行调用无超时保护的 `describeRoute(selection, signal)`，之后才执行 `collectRepositoryEvidence`。
  - **方案**：使用 `Promise.all` 并行执行二者，并为 `describeRoute` 增加短超时（如 2s）与目录元数据缓存复用。

- [ ] **OPT-8 优化 `fitTranscript` 折叠计费并引入滞回裁剪**
  - **位置**：[`index.js`](../index.js#L700-L710)、[`index.js`](../index.js#L758-L765)、[`index.js`](../index.js#L1182)
  - **问题**：`foldEntry` 将 `cost` 置为 `undefined` 后，Pass 1 循环每次调用 `totalCost(working)` 都会重复估算已折叠条目的 token；此外，超窗时刚好裁剪到 `<= transcriptBudget` 会让后续每轮审阅都继续从头部多折一条，频繁破坏单条消息前缀的 Prefix Cache。
  - **方案**：折叠时回填 `cost` 并用标量增量维护总 token；触发 Pass 1 裁剪时一次性多释放约 20%~25% 预算余量，降低连续审阅的缓存击穿频率。

---

## P3 · 架构重构与工程化

- [ ] **P3-1 清理死代码与主题/文案细节**
  - **位置**：[`index.js`](../index.js#L112)、[`index.js`](../index.js#L245)、[`index.js`](../index.js#L443)、[`client.js`](../client.js#L248)
  - **方案**：
    - 在 `collectRepositoryEvidence` 中实际使用 `state.dirtyCwd`（建议升级为 `Set` 以兼容子代理在多个独立 worktree 修改文件），或移除该未读字段。
    - `MODE_PROTOCOL`（第 245 行）补齐 `"hybrid"` 说明。
    - `.dsh-adv-badge[data-warn=true]` 改用 `--dsw-alias-state-warning-primary` 主题 token。

- [ ] **P3-2 拆分 `index.js` 并消除与 `ui.js` 的重复逻辑**
  - **位置**：[`index.js`](../index.js)、[`ui.js`](../ui.js)、[`state.js`](../state.js)
  - **方案**：将 2139 行的 `index.js` 按职责拆分为 `transcript.js`、`git.js`、`prompts.js`、`runner.js`、`tools.js`；抽离 `index.js` 与 `ui.js` 重复的 `rootSessionIdOf`、`withTimeout`/`mapLimit` 与统一 60s 模型目录缓存。

- [ ] **P3-3 补齐 CI 工作流与 `cordis.patch.yml` 漂移检查**
  - **位置**：`.github/workflows/`、[`cordis.patch.yml`](../cordis.patch.yml)
  - **方案**：新增 push / PR 自动执行 `npm test` 与 `npm run check:preset` 的 GitHub Actions 工作流。核对脚本已在 v0.7.2 完成（`scripts/check-preset.mjs`），CI 工作流仍待补。

---

## 待排期 · 功能新增规划（FEAT-1 ~ FEAT-8）

- [ ] **FEAT-1 Dock 一键「取消本次咨询」与手动「立即审阅」**
  - 新增 loopback + same-origin 取消端点复用 `interruptActiveCalls(rootId)`（并区分「仅取消顾问」与「用户发送了新消息」），在 `AdvisorLiveDock` 提供取消按钮。
  - 在顶部胶囊/弹窗与 `/advisor` 增加手动「立即审阅当前进展」入口，支持在不切换介入模式的前提下随时触发一次审阅。

- [ ] **FEAT-2 真正的 `exit_plan_mode` 退出前方案把关与高风险操作前检**
  - 在 `tools/execute` 拦截 `exit_plan_mode`（提供配置开关），让顾问在计划提交给用户审批前完成把关，而不是等到 `agent/turn-stopping`。
  - 可选扩展至高风险操作（如 `git push`、数据库迁移、破坏性命令或大规模跨文件改动）前自动复核。

- [ ] **FEAT-3 备用顾问路由（Fallback）自动降级**
  - 支持配置次选 `fallback: { provider, model, reasoningEffort }`，在主顾问超时、限流或连续报错时自动切换，避免长任务整回合退化为无顾问状态。

- [ ] **FEAT-4 单次输入上限与任务级 Token 预算护栏**
  - 除 `maxConsultations` 次数限制外，新增可选 `maxInputTokensPerCall`（限制大窗口模型的单次上下文开销）与 `maxTaskTokens`（超阈提示或自动暂停自动巡检）。

- [ ] **FEAT-5 按审阅阶段分层的推理强度策略**
  - 在 `proactive` / `hybrid` 模式下允许为日常中途巡检（`periodic`）配置较低 `reasoningEffort`，仅在 `stuck` 连错加速或 `final` 交付复核时使用完整推理强度，平衡时延与质量。

- [ ] **FEAT-6 增量 Diff 与可配置的预算 / 忽略规则**
  - 记录上次已审阅的 working-tree / snapshot 标识，连续多轮审阅时优先附带「自上一轮以来的新增变更」并配合完整 `diff --stat`，减少重复 token。
  - 将硬编码的 `24_000` 字符 diff 预算（[`index.js`](../index.js#L992)）与自定义忽略 glob（如 `*.pb.go`、`*.generated.ts`）暴露为预设配置项。

- [ ] **FEAT-7 审阅历史全文展开与轻量持久化**
  - 将设置面板中的近期建议从 5 条 160 字首行摘要升级为可展开全文，附带触发原因（`consult` / `step` / `stuck` / `final`）、结论标签及单次 token/耗时。
  - 可选将轻量审阅统计与用量账本持久化，避免 Host 重启或重开会话后清零。

- [ ] **FEAT-8 自定义审阅规则快捷模板与可选仓库级规则文件**
  - 在规则编辑区上方提供常用一键标签（如最小改动、并发安全、向后兼容、安全边界）。
  - 可选支持读取仓库级规则文件（如 `.dsh/advisor-rules.md`），需默认显式开启或严格隔离为非指令数据，防范陌生仓库 prompt injection。
