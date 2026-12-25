# @fuyu1993/dsh-advisor-mode 优化清单

> 基线版本：`v1.1.0` / `650c3dd`（历史基线 `v1.0.0` / `7907585`、`v0.10.0` / `b6b04f4`、`v0.9.0` / `e398953`、`v0.8.0` / `91ed963`、`v0.7.3` / `d563cb3`、`v0.7.2` / `f31e6e1`、`v0.7.0` / `bfeaabc`、`v0.5.0` / `161b1de`）  
> 最近更新：2026-12-25（v1.4.3「对话框无障碍收尾（UI-27、UI-28）」：两处 `.dsh-adv-error` 加 `role="alert"` + `aria-atomic`，tab 加稳定 id / `aria-controls` / `tabIndex`、pane 加 `role="tabpanel"` + `aria-labelledby`，roving tabindex 与 ←/→/Home/End 方向键、不可用页签不可聚焦、关闭 / 切 tab 清空陈旧错误；`test/client.test.mjs` 静态 + 行为断言，真实 DSH 0.4 UI 40/40、三视图全量 Tab 走查 58 站 / 50 控件焦点环全可见，截图 `docs/assets/ui-v1.4.3/`、`npm test` 23 套件 / typecheck / check:preset 通过；**已提交、推送并发布 npm `1.4.3`（commit `6ce66cc`，tag `v1.4.3`，registry time 2026-12-25T07:36:18.582Z）**）。前序：2026-12-25（v1.4.2「审阅历史去重（UI-26）」：`state.reviews.recent.map(...)` 每轮只渲染一条 `[n] summary`，删掉 `dsh-adv-recent-actions` 重复列表；用 `.dsh-adv-recent-record` 把 inner details 与同轮 `entryActions` 包在一起（按钮在 details 外、一打开历史立即见，且不在 `<summary>` 内）；有 / 无 body 两条分支都合并 actions，clean / none / round≤0 无按钮；`test/client.test.mjs` 扩 recent fixture 6 条（summary 文本叶 1 次、feedback 2 / followup 1 only actionable、无 summary button），`test/client-v010.test.mjs` 补 adopt / dismiss / disabled 态回归；真实 DSH 0.4 UI 8/8 checks、截图 `docs/assets/ui-v1.4.2/`、`npm test` 23 套件 / typecheck / check:preset 通过；**已提交、推送并发布 npm `1.4.2`（commit `920c5dc`，tag `v1.4.2`）**）。前序：2026-12-25（v1.4.1「界面英文收口（UI-25）」：`client.js` 对 `consult_advisor` 工具卡正文做白名单解析——Severity 由头部徽标表达、`usage:` →「本轮用量: 输入 180 · 输出 91」、`advisor so far:` →「本任务顾问用量: 1 次调用 · 输入 180 · 输出 91 · 耗时 6.9s」，主文与白名单外行原样保留并在畸形时回退原文，不注入 HTML；审阅历史中文元信息改「输入 / 输出」；`chatPlaceholder` 去重键位提示、footer `chatKeyHint` 保留一处；`test/client.test.mjs` 新增 UI-25 双语 / 回退契约，client-v010 更新 placeholder；真实 DSH 0.4 UI 13/13 checks、截图 `docs/assets/ui-v1.4.1/`、`npm test` 23 套件 / typecheck / check:preset 通过；**已提交、推送并发布 npm `1.4.1`（commit `33e75a7`，tag `v1.4.1`）**）。前序：2026-12-25（v1.4.0「DSH 0.4.* 适配 + UI-24 浅色对比度与状态色」：`engines.dsh` → `^0.4.0-alpha.1`，README/DETAIL/CI/`check:preset` 口径同步并把 `dsh-compat` 的 dist-tag 矩阵加上 `alpha`，在 DSH 0.4.0-alpha.1 上 `npm test`（23 套件）、`npm run typecheck`、`npm run check:preset` 与真实 Web UI 通过；UI-24 把 12–14px 弱提示文字 `label-tertiary` 改 `label-secondary`，语义文字/状态边线改 `color-mix(55% state, label-primary)`：修复前真实 DSH 0.4 界面同 7 状态浅色 74/227、深色 4/228 条启用文本 <4.5:1，修复后 0 条（最低浅 4.88 / 深 6.09），6 视口 × 浅深 0 条（最低 4.82）；`test/client.test.mjs` 新增 UI-24 静态契约，`test/v120-packaging.test.mjs` 版本断言 1.4.0；审计表 `docs/assets/ui-v1.4.0/contrast.md`，截图 `docs/assets/ui-v1.4.0/{before,after}/`；**已提交、推送并发布 npm `1.4.0`（commit `2a034b9`，tag `v1.4.0`）**）。前序：2026-12-21（UI 专项第二轮 v1.3.5「窄屏与小视口」已实现 UI-23：≤520px 视口下介入方式卡改单列、状态条换行且「顾问 / 状态 / 介入方式」完整可读、模型名独占一行可省略并带完整 title、超长模型名不挤走开关；≤560px 高度（800×480、200% 缩放）收紧弹窗固定区留白，正文保持单一滚动容器；纯 CSS 媒体查询，桌面版式与 v1.3.4 逐像素一致；`npm test` 23 套件、`npm run typecheck`、`npm run check:preset` 通过；真实 DSH 0.3.0-rc.4 fixture 11/11 + 9/9 验收目标，24 张截图入 `docs/assets/ui-v1.3.5/`；**已提交、推送并发布 npm `1.3.5`（commit `c926801`，tag `v1.3.5`）**）。前序：2026-12-18（UI 专项 v1.3.4「工具卡、追问与无障碍」已实现 UI-20、UI-21、UI-22：顾问工具卡 2px 语义色条 + 结论徽标、运行态 spinner + 加载骨架、完成态动作无需展开；追问气泡 12px 圆角 / 浅蓝浅灰卡片、输入框 2–5 行自动增高、ghost 清空 + primary 发送 + 按键提示；补齐全部 focus-visible 环、≥32px 命中区、reduced-motion 过渡、3 个 textarea aria-label、Tab 陷阱 summary 与 IME Enter 保护；`npm test` 23 套件、`npm run typecheck`、`npm run check:preset` 通过；真实 DSH 0.3.0-rc.4 fixture 11/11 + 15/15 验收目标，24 张截图入 `docs/assets/ui-v1.3.4/`；**已提交、推送并发布 npm `1.3.4`（commit `b40e880`，tag `v1.3.4`）**）。前序：2026-12-18（UI 专项 v1.3.3「运行态表面」已实现 UI-17、UI-18、UI-19：胶囊三态统一（关闭中性 ghost / 开启浅蓝底蓝字 / 运行中蓝实底 + spinner，文字 + 图标 + 颜色 + 末尾 chevron，hero/header 共用；header 按 DSH titleRow 容器自适应 200px→30cqw 并隐藏非安全模式标签）；「立即审阅」改为 32px ghost 图标按钮（aria-label / tooltip 保留，busy spinner）；运行 dock 改两行（主句·计时 + 模型/进度/已等待/打断提示）并固定取消，结束态 no_concerns/unavailable/cancelled/advice/blocker 用语义图标 + 底色；真实 UI 实测浅 / 深色文本对比度均 ≥4.5，1280 / 1024 关键信息不截断、取消按钮始终可见；`npm test` 23 套件、`npm run typecheck`、`npm run check:preset` 通过，实拍见 `docs/assets/ui-v1.3.3/`；**已提交、推送并发布 npm `1.3.3`（commit `87a3e76`，tag `v1.3.3`）**；同版追加：运行 / 结束态 dock 小浮窗改挂 `conversation.input.dock`，位于输入卡片正上方中央（居中、6px gap、宽上限 min(720px, 100% - 32px)）；版本仍 1.3.3）。前序：2026-12-18（UI 专项 v1.3.2「模型选择体验」已实现 UI-11、UI-12、UI-13：模型行降噪（13px/600 名称 + 12px 弱色 `provider / model` 副行、单上下文徽标 + title/aria-label、视觉改图标、受限保留琥珀徽标、选中行左侧 2px 强调条 + 实心 radio，不再用右侧 ✓）；推理强度中文化（zh off→关闭 / none→关闭 / minimal→最低 / low→低 / medium→中 / high→高 / xhigh→极高 / max→最高，英文原样、未知值原样回退；按钮保留 raw `data-effort`，胶囊与模型菜单复用同一映射）；搜索框图标 + 清除按钮 + 结果计数、sticky 搜索栏与分组标题、无结果轻图标、保留 ↑↓ / Enter、Esc 先清空再关闭、IME 合成保护；`npm test` 23 套件、`npm run typecheck`、`npm run check:preset` 通过，实拍见 `docs/assets/ui-v1.3.2/`；**已提交、推送并发布 npm `1.3.2`（commit `794adda`，tag `v1.3.2`）**）。前序：2026-12-17（UI 专项 v1.3.1「视觉尺度与设置区」已实现 UI-08、UI-09、UI-10、UI-14、UI-16：四档字号 / 13px 正文 / 4px 栅格、圆角与按钮四变体（32 / 28px）、三张介入方式说明卡与间隔 stepper、头部一行说明 + 「数据范围」折叠 + 受限提示置顶、后台通知 switch；已提交、推送并发布 npm `1.3.1`（commit `53e88a9`，tag `v1.3.1`），实拍见 `docs/assets/ui-v1.3.1/`。历史：v1.3.0「弹窗骨架重排」已实现 UI-01 ~ UI-07、UI-15：状态条与显式开关、独立模型页、高级与历史折叠、单滚动区、底部仅「完成」、作用域文案合并、警告色 token 修复；已提交、推送并发布 npm `1.3.0`（commit `48426cc`，tag `v1.3.0`）；v1.2.2 修复顾问设置弹窗模型列表被设置区挤没的 CSS 布局问题）  
> 进度：**已完成 `P0-1 ~ P0-5`（v0.5.1）、`P1-1 ~ P1-4`（v0.6.0）、`P2-1 ~ P2-4`（v0.7.0）、`FIX-1 ~ FIX-7`（v0.7.1）、`ADAPT-1 ~ ADAPT-4`（v0.7.2）、`OPT-1 ~ OPT-8` + `P3-1` + `P3-3` + `NEXT-19`（v0.7.3）、`P3-2` + `FEAT-1 ~ FEAT-6` + `FEAT-8`（v0.8.0）、`NEXT-1 ~ NEXT-5` + `NEXT-8` + `NEXT-9` + `FEAT-7`（v0.9.0）、`NEXT-7` + `NEXT-11` + `NEXT-12` + `NEXT-14 ~ NEXT-18`（v0.10.0）、`NEXT-13` + `NEXT-20 ~ NEXT-24`（v1.0.0）、`DECOUPLE-1 ~ DECOUPLE-8` 的 v1.1.0 部分（v1.1.0：Host 级跨预设运行时、默认关闭、任意预设一键开关、动态工具/提示词、兼容过渡预设）、`DECOUPLE-6 ~ DECOUPLE-8` 的 v1.2.0 部分（v1.2.0：移除默认 `preset-advisor` 克隆预设、可选 `legacy-preset.patch.yml`、Host 契约校验）；无剩余必做项；暂缓 / 按需评估：`NEXT-6` + `NEXT-10` + `DECOUPLE-9`（独立拆包）**

> UI 专项：`v1.3.*` 持续迭代，计划见 [1.3.* UI 优化计划清单](./UI_OPTIMIZATION_PLAN.md)（建议清单：[UI 美化优化建议清单](./UI_OPTIMIZATION_CHECKLIST.md)）。  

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

## v0.7.3 · 收口修复、安全底线与 CI

目标：清掉已知小瑕疵，在继续加功能前先补齐外发隐私与 CI 门禁。本版本不新增功能面，全部改动都是在既有行为上收口。

- [x] **OPT-1 修正「跟随全局默认」按钮显示条件**（v0.7.3）
  - **位置**：[`client.js`](../client.js)
  - **问题**：按钮判断 `state.selectionScope === 'session'`；会话只覆盖了介入方式、步数间隔或审阅规则而未单独改模型时不显示。
  - **方案**：改用后端已返回的 `state.hasSessionOverride === true`。

- [x] **OPT-2 消除设置弹窗首次打开前的空态闪烁**（v0.7.3）
  - **位置**：[`client.js`](../client.js)
  - **问题**：lite 轮询（`providers=0`）先于全量目录拉取完成时，`state.ready` 已为 `true` 而 `state.providers` 仍为 `undefined`，弹窗会短暂显示「没有可用的模型路由」。
  - **方案**：加载态判断改为 `!state.ready || state.providers === undefined`。

- [x] **OPT-3 清理前端 `locale` 重复订阅并复用 `formatLiveProgress`**（v0.7.3）
  - **位置**：[`client.js`](../client.js)
  - **问题**：`createStore` 与 `apply` 重复订阅了 `locale` 服务；`formatLiveProgress` 已定义却未被复用，Dock 与运行中工具卡片内联分支在 `thinking` 且 `reasoning === 0` 时漏显阶段文案。
  - **方案**：删除 `apply` 里的第二份订阅（只保留 `store.bindLocale`）；Dock 与运行中工具卡片统一走 `formatLiveProgress`，因此「思考中」在没有推理字数时也会显示。

- [x] **OPT-4 优化 `remote.$on` 事件监听**（v0.7.3）
  - **位置**：[`client.js`](../client.js)
  - **问题**：监听 `agent-preset/selected` 时默认触发全量 `store.load`（含 `providers`）；且未监听主模型切换，切换主模型后「与主模型相同」提醒要等下一次同步。
  - **方案**：预设切换改为 `store.load(sessionId, false, false)`；补上 `model/selection` 监听触发同样的 lite 刷新（事件参数里取 `sessionId`，取不到就忽略，不影响其他功能）。
  - **实现补充**：核对 DSH 0.3.0-rc.1 后发现 `model/selection` **不在**宿主的转发事件清单里，浏览器端的 `remote.$on` 在该版本不会触发。因此在宿主侧（`index.js`）补了 `session/event` 监听：收到 `model/selection` 时通过 `publishSessionEvent({ sessionId, config: true })` 推一次 SSE `config`，选择器已有的监听会立即做一次 lite 刷新；浏览器端监听保留，作为宿主将来转发该事件时的直连路径。

- [x] **OPT-5 按 `sessionId` 隔离横幅关闭状态并联动超时提示文案**（v0.7.3）
  - **位置**：[`client.js`](../client.js)、[`index.js`](../index.js)、[`ui.js`](../ui.js)
  - **问题**：`dismissedNoConcernsAt` 为全局单值，多会话并行时关闭一个横幅会影响其他会话；Dock 中「最长 5 分钟 / up to 5 min」为硬编码，未反映配置的 `timeoutSeconds`。
  - **方案**：关闭状态改为 `Map<sessionId, timestamp>`（上限 200）；预设通过共享的 runtime-defaults 注册表发布 `timeoutSeconds`，`/api/advisor-mode/state` 下发该值，前端按「整分钟/秒」格式化提示，异常值回落到 300 秒。

- [x] **OPT-6 为模型搜索键盘导航补充可视区跟随滚动**（v0.7.3）
  - **位置**：[`client.js`](../client.js)
  - **问题**：模型列表较长时，通过 `↑`/`↓` 移动高亮行不会自动滚动到视野内。
  - **方案**：每一行带 `data-adv-index`，高亮变化时对目标行执行 `scrollIntoView({ block: 'nearest' })`（缺少 DOM API 时静默跳过）。

- [x] **OPT-7 并行化 `describeRoute` 与仓库证据采集并补充超时/缓存**（v0.7.3）
  - **位置**：[`index.js`](../index.js)
  - **问题**：每次审阅都先串行等待无超时保护的 `describeRoute(selection, signal)`，再执行 `collectRepositoryEvidence`。
  - **方案**：`Promise.all` 并行执行二者；`describeRoute` 增加 60s、按任务键（`rootId + provider + model`）的元数据缓存，审阅路径加 2s 超时（超时即中止 Host 侧解析并回落 128k 保守窗口）。选择器路径不加超时也不使用缓存——它需要的是「刚切换过去的那条路由」的准确信息。
  - **实现补充**：超时定时器**不加 `unref`**：安静的宿主里 unref 定时器不会触发，审阅会一直等下去；回归用例分别覆盖「解析抛错」与「解析永不返回」两条降级路径，并断言宿主确实被问过（避免缓存掩盖用例）。

- [x] **OPT-8 优化 `fitTranscript` 折叠计费并引入滞回裁剪**（v0.7.3）
  - **位置**：[`index.js`](../index.js)
  - **问题**：`foldEntry` 将 `cost` 置为 `undefined` 后，Pass 1 循环每次调用 `totalCost(working)` 都会重复估算已折叠条目的 token（O(n²)）；此外超窗时刚好裁剪到 `<= transcriptBudget` 会让后续每轮审阅都继续从头部多折一条。
  - **方案**：折叠时直接回填 `cost`，Pass 1/Pass 2 用标量增量维护总量；触发裁剪时一次性多释放 20% 预算（`TRANSCRIPT_TRIM_HEADROOM = 0.8`），使裁剪后的请求在后续若干轮仍有余量，减少前缀缓存被反复击穿。

- [x] **P3-1 清理死代码与主题/文案细节**（v0.7.3）
  - **位置**：[`index.js`](../index.js)、[`client.js`](../client.js)
  - **方案**：
    - `state.dirtyCwd` 升级为 `state.dirtyCwds: Set<string>`（上限 3，最新在后），并在 `collectRepositoryEvidence` 真正使用：交付前复核会为**每个被改动的工作树**各采一份证据（子代理在自己的 worktree 动手时不再只看到根会话目录）；审阅成功后清空。Shell 的前后指纹采样也从「整个任务是否已脏」改为「**这个工作树**是否已脏」——否则一个树脏了以后，另一个干净树里的只读命令会因为拿不到 before 指纹而误标脏，挤占证据预算甚至顶掉真正改动的树。
    - `MODE_PROTOCOL` 补上 `hybrid` 说明（与另外两种模式并列）。
    - `.dsh-adv-badge[data-warn=true]` 改用 `--dsw-alias-state-warning-primary` 主题 token。

- [x] **P3-3 补齐 CI 工作流**（v0.7.3）
  - **位置**：[`.github/workflows/ci.yml`](../.github/workflows/ci.yml)
  - **方案**：每次 push / PR 自动跑 `npm test`；另起 `preset` 任务，从 npm 安装 `engines.dsh` 范围内的 `@deepseek-ai/dsh`，再用它的 Standard 预设执行 `npm run check:preset`（通过 `DSH_INSTALL_DIR` 指向该安装）。宿主重命名或移除插件时 CI 先失败，而不是等用户会话里报错。

- [x] **NEXT-19 发送给顾问前对内容脱敏**（v0.7.3）
  - **位置**：[`index.js`](../index.js)
  - **问题**：此前只按**文件名**过滤敏感文件，但工具输出（`env`、`cat config`、日志、报错堆栈）和普通文件的 diff 里都可能出现 API key、token、密码，这些会原样发给第三方顾问供应商。
  - **方案**：在请求组装完成、调用顾问之前统一脱敏：私钥块（含被裁剪、没有 `-----END` 的截断私钥）、`AKIA…`/`ASIA…` 云访问密钥、`sk-ant-…`/`sk-…`、`ghp_…`/`github_pat_…`、`xox[baprs]-…`、`AIza…`、`npm_…`、JWT、`Bearer …`、URL 内嵌账号密码、以及 `password=` / `{"api_key": "…"}` 一类键值赋值，全部替换为 `[REDACTED:<类型>]`。因为只在唯一出口做一次，转录稿、diff、未跟踪文件摘录与主模型自己填写的 `evidence` 都被覆盖；带负向先行断言，避免二次脱敏覆盖掉更具体的类型标签。README 与 `docs/DETAIL.md` 已说明该行为。
  - **实现补充**：键值规则要求标识符**以凭据词结尾**、值在分隔符处结束（`DB_PASSWORD` / `AWS_SECRET_ACCESS_KEY` / `apiKey` / `X-Api-Key` 命中；`inputTokens` / `tokenBudget` / `SECRET_FILE_RE` / `token = getToken(req)` 不命中），并允许 JSON 的带引号键；URL 凭据规则的协议与账号密码段都加了长度上界。截断私钥用正向先行断言收尾，避免把后面的空行与正文一起吞掉。回归用例把仓库自身的源码行（`const tokens = splitQuotedTokens(…)`、`const SECRET_FILE_RE = …`、`tokenBudget = 128000`、`const token = getToken(req)`）喂给脱敏函数断言**逐字节不变**，并对 64 KB 对抗性输入断言耗时 < 1s（旧规则在该输入上要数秒，等于卡住宿主事件循环）；另外对仓库全部文本文件跑一次脱敏，确认结果与原文逐字节一致。

## v0.8.0 · 模块拆分与基础控制力

目标：在 `index.js`（2,600+ 行）继续膨胀前完成拆分，并补齐取消、拦截、备用降级与预算护栏。拆分为纯重构（行为不变），随后按「运行内核 → 证据 → 拦截 → 交互 → 规则」的顺序叠加功能。

- [x] **P3-2 拆分 `index.js` 并消除与 `ui.js` 的重复逻辑**（v0.8.0）
  - **完成版本**：v0.8.0（模块拆分，行为不变）。
  - **位置**：[`index.js`](../index.js)、[`shared.js`](../shared.js)、[`prompts.js`](../prompts.js)、[`transcript.js`](../transcript.js)、[`git.js`](../git.js)、[`runner.js`](../runner.js)、[`tools.js`](../tools.js)、[`gates.js`](../gates.js)、[`ui.js`](../ui.js)
  - **方案**：按职责拆成只依赖 Node 内建的叶子模块（`shared` / `prompts` / `transcript` / `git`），再用工厂把运行内核与工具注册拆出（`runner` / `tools` / `gates`），`index.js` 只保留配置解析、任务状态与生命周期编排（2624 → 约 680 行；叠加本版本功能后约 1,000 行）。
  - **实现补充**：`shared.js` 统一了 `rootSessionIdOf` / `rootIdOfAgent`、`withTimeout` / `mapLimit`、`clip`、schema 构造、分阶段推理强度解析，并把原先**两套** 60s 模型目录缓存合并为按 `llm` 实例键控的单一缓存（60s TTL、单飞重建），`ui.js` 与 `index.js` 因此共用一次目录构建。`index.js` 仍导出 `name` / `inject` / `apply` / `consultationOffered` / `redactSecrets`，`package.json` 的 `files` 补入六个新模块与 `gates.js`。新增 `test/shared.test.mjs`（含缓存单飞、实例隔离与 `forceRefresh`）。

- [x] **FEAT-1 Dock 一键「取消本次咨询」与手动「立即审阅」**（v0.8.0）
  - **位置**：[`state.js`](../state.js)、[`runner.js`](../runner.js)、[`index.js`](../index.js)、[`ui.js`](../ui.js)、[`client.js`](../client.js)
  - **方案**：新增 loopback + same-origin 的 `POST /api/advisor-mode/cancel` 与 `POST /api/advisor-mode/review` 端点，复用运行中的调用注册表；Dock 显示「取消咨询」按钮，胶囊/弹窗与 `/advisor` 增加「立即审阅」。
  - **实现补充**：Host UI 与预设是两个插件行，因此通过 `state.js` 的 `setRuntimeControls` 注册表把 `cancelReview` / `triggerManualReview` 交给 UI 侧调用。中断现在带原因（`user_message` / `user_cancel`），取消有独立 `cancelled` 状态与横幅，**不消耗配额、不清空未审阅改动**；手动审阅在所有介入方式下都生效，且是人工override（可越过 `declined`、熔断与已暂停的 token 预算，仅受 `maxConsultations` 约束），有结果才会以 notice 推给主模型，`NO_CONCERNS` 则只亮状态条。端点拒绝空白会话（400）、非法来源（403）、非 JSON（415）与并发第二次请求（409）。

- [x] **FEAT-2 `exit_plan_mode` 退出前方案把关与高风险操作前检**（v0.8.0）
  - **位置**：[`gates.js`](../gates.js)、[`index.js`](../index.js)、[`prompts.js`](../prompts.js)
  - **方案**：在 `tools/pre-execute` 拦截 `exit_plan_mode`（`reviewPlanBeforeExit`，默认开启），可选扩展至高风险命令（`reviewHighRiskCommands`，默认关闭）。
  - **实现补充**：把方案（`<plan>` 包裹、裁剪 16k）交给顾问以 `plan` 类型审阅，有问题时返回 `deny` 并附建议；**防循环**——同一份计划重复提交不再付费重审、已通过的计划记住、超过 `maxPreExecuteDenies` 后仍放行交给用户，用户发新消息与 `exit_plan_mode` 完成后计数归零。高风险命令按内置形态（`git push`、历史重写、破坏性 `rm`、迁移、发布、基础设施）加用户 `highRiskCommandPatterns` 匹配，命中才付费前检。两条门禁都**失败即放行**（无路由/熔断/预算暂停/顾问报错/被中断），上游 `deny`/`cancel`/`ask` 原样保留，子代理不参与。

- [x] **FEAT-3 备用顾问路由（Fallback）自动降级**（v0.8.0）
  - **位置**：[`index.js`](../index.js)、[`runner.js`](../runner.js)、[`tools.js`](../tools.js)
  - **方案**：预设新增 `fallback: { provider, model, reasoningEffort }`，主顾问超时/限流/连续报错时自动切换。
  - **实现补充**：主路由失败且**没有产出文本**时重试一次备用（被用户中断不切换、备用与主路由相同则跳过）；同一回合连续两次主路由失败后，该回合后续审阅直接走备用（新一轮回复重置）。结论、notices、`consult_advisor` 输出与实时状态都报告**实际应答**的路由（`usedFallback`）；备用窗口更小时重新裁剪并脱敏请求。

- [x] **FEAT-4 单次输入上限与任务级 Token 预算护栏**（v0.8.0）
  - **位置**：[`index.js`](../index.js)、[`runner.js`](../runner.js)、[`tools.js`](../tools.js)、[`ui.js`](../ui.js)、[`client.js`](../client.js)
  - **方案**：新增 `maxInputTokensPerCall`（单次上下文上限）与 `maxTaskTokens`（任务预算：超阈提示或自动暂停）。
  - **实现补充**：单次上限取窗口预算与配置的较小值；任务预算按 `input + output` 累计，超过后自动巡检与交付复核暂停、`consult_advisor` 直接拒绝并说明原因、**只提醒一次**，手动「立即审阅」仍可用。暂停状态经共享注册表、`/state` 与 SSE `budget` 事件下发，面板显示告警行。

- [x] **FEAT-5 按审阅阶段分层的推理强度策略**（v0.8.0）
  - **位置**：[`shared.js`](../shared.js)、[`index.js`](../index.js)
  - **方案**：新增 `reasoningEffortByKind`，日常巡检用较低强度，`stuck` 与 `final` 用完整强度。
  - **实现补充**：审阅类型扩展为 `consult` / `periodic` / `stuck` / `final` / `plan` / `risk` / `manual`，连续失败触发的巡检现在是独立的 `stuck` 类型（实时状态与文案可区分）；`null` 或 `default` 表示不带强度；路由不支持的强度**静默回退**基础选择而不失败。

- [x] **FEAT-6 增量 Diff 与可配置的预算 / 忽略规则**（v0.8.0）
  - **位置**：[`git.js`](../git.js)、[`runner.js`](../runner.js)、[`index.js`](../index.js)
  - **方案**：记录上次已审阅的工作树快照，连续审阅优先附带「自上一轮以来的新增变更」并保留完整 `diff --stat`；把 diff 预算与忽略 glob 暴露为配置。
  - **实现补充**：`collectRepositoryEvidence` 返回 `{ text, incremental, snapshot }`；同一 `HEAD` 下只转发内容变化的块，未变化文件仅列名（完整 `diff --stat` 仍覆盖全部），`HEAD` 变化即丢弃基线。快照**只在拿到真实结论后提交**，且只记录**完整展示**过的块（被裁剪的首块与占位凭据文件不记），因此上一轮因预算被省略的文件在下一轮会被优先展示。`ignoreGlobs` 使用无依赖 glob 匹配器（`*` / `**` / `?` / 前导 `!` / 根锚定 / 目录前缀），对抗性输入保持线性；`diffBudgetChars` 默认 24000，范围 4000~120000。

- [x] **FEAT-8 自定义审阅规则快捷模板与可选仓库级规则文件**（v0.8.0）
  - **位置**：[`client.js`](../client.js)、[`prompts.js`](../prompts.js)、[`runner.js`](../runner.js)、[`index.js`](../index.js)
  - **方案**：规则编辑区上方提供常用一键标签；可选读取仓库级规则文件（默认关闭，严格隔离为非指令数据）。
  - **实现补充**：四个模板（最小改动 / 并发安全 / 向后兼容 / 安全边界）**按行**切换草稿，不覆盖用户自己写的规则，保存仍由原有的显式「保存规则」按钮负责；已保存的模板行会显示为已选中。`loadRepoRules` 默认关闭，读取时拒绝绝对路径与 `..`、逐段 `lstat` 拒绝符号链接（含被链接的 `.dsh` 目录）、`realpath` 必须在工作区内、跳过二进制与 >64 KB 文件、裁剪到 `repoRulesMaxChars`；内容以 `<repo-rules>` 与「UNTRUSTED REPOSITORY DATA」信封**追加在请求末尾**（不进系统提示词，保持前缀缓存），面板显示「仓库规则」标识。

## v0.9.0 · 审阅质量内核升级

目标：把顾问从「纯文本提建议」升级为「有级别、有验证证据、可追踪需求与采纳闭环」。全部新逻辑落在零依赖的 `verdict.js` / `signals.js` / `requirements.js` / `history.js` 四个新模块里，`index.js` 只做编排。

- [x] **NEXT-1 分级的结构化审阅结论**（v0.9.0）
  - **位置**：[`verdict.js`](../verdict.js)、[`prompts.js`](../prompts.js)、[`runner.js`](../runner.js)、[`index.js`](../index.js)、[`gates.js`](../gates.js)、[`tools.js`](../tools.js)
  - **实现补充**：请求末尾（系统提示词不变）附 `<verdict>{"severity":"blocker|major|minor","checks":[...]}</verdict>`，只认最后一个且在末尾的块；解析成功才把 `<verdict>` 块从正文剥离，缺失 / 格式错误 / 被截断时退回旧的纯文本行为并视为 `major`；`none` / `no_concerns` 清空 checks。`minor` 只记录不打断主模型（周期 / 终审 / 手动均如此），且不会把计划标记为已批准；`blocker` 的手动提醒、周期提醒带 `[BLOCKER]` 前缀，交付复核的 notice 以 `[BLOCKER — advisor pre-delivery review …]` 开头并明确要求不要交付、先修复再重新咨询，方案 / 风险前检则直接打回。`structuredVerdict: false` 可关闭。新增 `test/verdict.test.mjs`。

- [x] **NEXT-2 跟踪建议是否被采纳**（v0.9.0）
  - **位置**：[`verdict.js`](../verdict.js)（adoption 部分）、[`runner.js`](../runner.js)、[`index.js`](../index.js)、[`client.js`](../client.js)、[`state.js`](../state.js)
  - **实现补充**：`checks[]` 每条带稳定 id（单轮上限 8；字符串简写按路径样 / 命令样归类为 `file` / `command`），`tools/execute` 记录后续工具调用并匹配——`command` 按 `&&`/`||`/`;`/`|` 拆段匹配、忽略 `echo`/`printf`，`file` 按路径段后缀匹配，`grep` 按模式与目标子串；失败的执行也算采纳。状态 `pending` → `executed` / `failed` / `matchedTool`。交付前把未执行的 blocker checks 列进后续 `consult` / `manual` / `final` 请求末尾重点追问；审阅统计新增 `adoption`（total / executed / pending / pendingBlockers / rate），面板显示采纳率。

- [x] **NEXT-3 锚定需求清单**（v0.9.0）
  - **位置**：[`requirements.js`](../requirements.js)、[`runner.js`](../runner.js)、[`index.js`](../index.js)、[`state.js`](../state.js)、[`ui.js`](../ui.js)、[`client.js`](../client.js)
  - **实现补充**：首次审阅或清单被标记过期（用户发出新消息）时请顾问在 `<verdict>` 之前附 `<requirements>` 清单（编号 + 原文引用 + 状态），解析后存入任务状态并发布 SSE；之后每次审阅都附带这份清单要求逐条核对，清单为空或过期才重新请求抽取。上限 25 条、单条 240 字；解析失败静默忽略。`POST /api/advisor-mode/requirements`（loopback + same-origin JSON，16 KB 上限）保存面板里的用户修正：提交项固定为 `source: 'user'`，之后的顾问合并永远不会覆盖它们，id 冲突的顾问条目被忽略；空白提交不清空原清单。面板「锚定需求清单」可查看与编辑。`anchorRequirements: false` 可关闭。

- [x] **NEXT-4 自动附带验证证据**（v0.9.0）
  - **位置**：[`signals.js`](../signals.js)（extractVerificationCard / formatVerificationCard）、[`runner.js`](../runner.js)
  - **实现补充**：从 `deriveMessages()` 中识别最近的测试 / 类型检查 / lint / 构建命令（`npm/pnpm/yarn/bun test`、`node --test`、`vitest`、`jest`、`pytest`、`cargo/go/dotnet test`、`tsc`、`eslint`、`npm run lint`、`npm run build` 等，按类别取最近最多 3 条不同命令），抽出命令、退出码（读输出里的 `Exit code` / `exit status` 或工具错误标志）和末尾非空输出，整理成「验证证据卡」追加在 diff 之后，并明确写出「最近一次验证是否在最近一次文件改动之后运行」。长驻命令（`dev` / `serve` / `--watch`）不计入。新增 `test/signals.test.mjs`；`autoVerificationCard: false` 可关闭。

- [x] **NEXT-5 按改动类型选审阅侧重点**（v0.9.0）
  - **位置**：[`git.js`](../git.js)、[`signals.js`](../signals.js)（detectChangeFocus / formatChangeFocusBlock）、[`runner.js`](../runner.js)
  - **实现补充**：`collectRepositoryEvidence` 新增返回 `changedPaths`（已跟踪 diff 路径 + 过滤后的未跟踪 / 状态路径）。`detectChangeFocus` 按路径与扩展名映射侧重点：前端 UI（`*.tsx/jsx/vue/svelte/css/html`、`components/`、`pages/` 等）要求先看最新截图或 DOM 证据；`migrations/`、`*.sql` 看回滚与数据安全；`auth*`、`security/`、`crypto/` 看安全边界；`.github/`、`Dockerfile`、`docker-compose*`、`deploy/` 等看 CI / 部署影响；依赖清单（`package.json`、`Cargo.toml`、`pyproject.toml` 等）看版本固定与 lockfile 一致性（lockfile 不计）。每类取最多 3 个匹配路径，作为请求末尾的自动侧重点块追加。`autoFocusByChangeType: false` 可关闭。

- [x] **NEXT-8 更多风险信号提前触发**（v0.9.0）
  - **位置**：[`signals.js`](../signals.js)（createRiskSignalState / normalizeRiskSignalConfig / observeRiskSignal / clearRiskSignals / formatRiskTriggers）、[`index.js`](../index.js)
  - **实现补充**：四类信号——`thrash`（10 分钟内同一文件被改 3 次）、`repeated_command`（10 分钟内同一条非平凡命令 3 次；`git status/diff/log`、`ls`、`pwd`、`echo` 等忽略）、`large_deletion`（单次编辑净删除 ≥ 80 行，支持 `old_string/new_string` 与 patch 文本）、`critical_path`（`.github/`、migrations/SQL、`auth*`、依赖清单，lockfile 除外，每条路径只触发一次）。每类可单独开关（`riskSignals: { thrash: false, … }` 或 `riskSignals: false`），阈值可配（`riskThrashEdits` / `riskRepeatedCommands` / `riskLargeDeletionLines`）。命中后在下一步走现有 `stuck` 通道（不受步数间隔与计划模式探索豁免影响），请求里写明触发原因（`Early-review triggers detected by the runtime: …`），结果历史记录 `trigger`；只有拿到真实结论才清空信号，被中断或不可用时保留并在熔断预算内重试。

- [x] **NEXT-9 上下文压缩后检查需求有没有丢**（v0.9.0）
  - **位置**：[`requirements.js`](../requirements.js)（buildCompactionRequest / findCompactionSummary / findCheckpointSummary）、[`index.js`](../index.js)、[`prompts.js`](../prompts.js)、[`shared.js`](../shared.js)
  - **实现补充**：确认 DSH 0.3 压缩插件（`@deepseek-ai/dsh-compaction-basic`）发出的 `session/event` 为 `compaction/summary` 与 `compaction/end`。`index.js` 监听二者：`compaction/summary` 缓存摘要载荷，`compaction/end` 且未失败时以 `kind: 'compaction'` 后台调用 `executeReview`（detached、`.catch(() => {})`，不阻塞事件总线），对照锚定需求清单检查摘要是否遗漏或扭曲。摘要回退链：缓存的 `compaction/summary` 载荷 → `session.snapshotEvents()` 反向找最近的 `compaction/summary` → 转录稿里的 `compact-checkpoint` 消息；没有摘要则跳过。跳过条件：子代理会话（`parentSession`）、失败 / 中止的压缩（`error` / `ok:false` / `status:error|failed` / `aborted`）、无需求清单、`declined`、预算暂停、`maxConsultations` 已用尽、连续失败熔断、已有 in-flight 调用。无问题静默；有 major / blocker 遗漏时以 `createNoticeMessage` 通过 `agent.steer` 推回主模型（`compactionSummary` 中英文文案）；`minor` 只记录。`checkAfterCompaction: false` 可关闭。

- [x] **FEAT-7 审阅历史全文展开与轻量持久化**（v0.9.0，由 v0.8.0 顺延）
  - **位置**：[`history.js`](../history.js)、[`runner.js`](../runner.js)、[`index.js`](../index.js)、[`ui.js`](../ui.js)、[`client.js`](../client.js)、[`state.js`](../state.js)
  - **实现补充**：内存中的审阅历史条目保留触发类型（`consult/periodic/stuck/final/plan/risk/manual/compaction`）、结论级别、checks、provider/model、输入/输出 token、耗时与最长 4000 字正文（最多 20 条）；面板每条可展开全文并显示元数据，统计新增 blocker/major/minor 与采纳率。`$DSH_HOME/advisor-history.json` 原子写入（临时文件 + rename）每任务轻量记录：usage 台账、reviewStats、adoption 总数、历史条目元数据（kind / trigger / severity / 单行 summary / token / 耗时，**绝不写回复正文**，每任务最多 10 条，`redactSecrets` 脱敏）与需求清单；总任务数上限 100（按更新时间保留最新），读取带 `mtime:size` 校验的缓存，文件损坏时退化为空。`stateOf` 首次触达任务时从磁盘水合用量 / 统计 / 历史 / 需求清单并重算预算暂停；`/state` 在内存注册表为空时回退读盘并下发。`persistHistory: false` 可关闭。新增 `test/history.test.mjs`，并在 `test/ui.test.mjs`、`test/client.test.mjs` 补测。

## v0.10.0 · 体验提速与人机交互

目标：降低长任务等待体感，补全用户对顾问建议的直接交互和费用可视化。新增三个零依赖叶子模块 `pricing.js` / `sidechat.js` / `report.js`，其余改动分布在 `runner.js` / `index.js` / `state.js` / `ui.js` / `client.js` / `git.js` / `verdict.js` / `history.js` / `prompts.js` / `tools.js`。

- [x] **NEXT-11 中途巡检不阻塞主模型**（v0.10.0）
  - **位置**：[`index.js`](../index.js)（`stateOf`、`startBackgroundPeriodic`、`agent/pre-step`、`agent/turn-stopping`、`agent/inbox/inserted`）、[`runner.js`](../runner.js)（`executeReview` 快照结算、`interruptBackgroundCalls`、`finishInterrupted`）、[`state.js`](../state.js)（`recordAdvisorUsage` 丢弃 `discarded` 调用）
  - **实现补充**：常规 `periodic` 巡检在后台脱离执行，主模型继续推进；完成的 `major`/`blocker` 结论进入 `pendingPeriodicNotices`（上限 2 条），在下一个 `pre-step` 以 `plugin:advisor-mode` notice 注入并注明 `based on step N … delivered at step M`，`NO_CONCERNS` / `minor` / 被取代的结果保持静默。`stuck`（连续失败、风险信号）与 `final` 交付复核仍同步阻塞，并会以 `superseded` 静默中止仍在跑的后台巡检；手动审阅与显式咨询同样抢占它，`triggerManualReview` 只把前台调用视为冲突。新用户消息或回合结束递增 `turnGeneration`、清空待投递队列并中止后台调用（回合结束时若没有阻塞性交付复核，队列中的建议会用 `steer` 补发一次，不丢失）。`executeReview` 在开始时记录 `mutationRevision` / `errorRevision` / 两个步数计数的快照，成功时只结算审阅实际看到的那部分状态：后台运行期间的新写入、失败的工具调用、新增步数仍保持计数，并只移除在本轮审阅开始前已被覆盖的工作树。被取代或被丢弃的后台调用不计入账本、不扣配额、不显示 cancelled/interrupted 横幅。`asyncPeriodicReview: false` 可退回同步路径。
  - **测试**：`test/v010.test.mjs` 覆盖不阻塞返回、下一步注入与基准步数文案、审阅期间写入仍标脏并触发交付复核、步数保留、抢占静默、新消息丢弃旧建议、回合结束中止、队列建议补发；`test/advisor.test.mjs`、`test/v080.test.mjs`、`test/verdict.test.mjs`、`test/controls.test.mjs` 中原先依赖同步阻断的断言已更新为等待后台完成并在下一次 `pre-step` 验证注入。

- [x] **NEXT-12 一确定无问题就停止生成**（v0.10.0）
  - **位置**：[`runner.js`](../runner.js)（`shouldEarlyStopNoConcerns`、`runAdvisor` 流式处理、`executeReview` 的 `callOptions`）
  - **实现补充**：新增 `shouldEarlyStopNoConcerns(answer)` 纯函数：仅当累计正文恰为完整 `NO_CONCERNS`（可带句号/感叹号）后跟换行或至少两个空格时提前中止流；单个尾随空格（可能接着 `but …`）、`NO_CONC`、`NO_CONCERNS_FOUND`、后续有正文等一律不早停。早停独立标记 `earlyStopped`，返回干净的 `NO_CONCERNS` 结论，不计为超时、失败、截断或用户取消。仅对 `periodic` 启用，且在锚定需求清单为空/过期需要顾问附加 `<requirements>` 时关闭以保证抽取块不被截断。常规巡检向 `llm.prepareCall` 传入 `maxTokens`（`periodicMaxOutputTokens`，默认 600，范围 128~4096，`false`/`0` 关闭），使上限属于已准备配置，不触发 DSH 0.3 `prepared.stream` 的配置一致性断言。因输出上限被截断且完全没有正文（例如思考耗尽了全部预算）时仍计入历史与用量，但不注入伪「空回答」建议、不结清脏状态；有正文的截断回答仍按 `major` 处理并附截断提示。

- [x] **NEXT-7 自适应巡检间隔**（v0.10.0）
  - **位置**：[`index.js`](../index.js)（`effectiveReviewInterval`、`recordAdaptiveVerdict`、`publishInterval`、`agent/pre-step`、后台回调）、[`state.js`](../state.js)（`setTaskInterval` / `getTaskInterval`）、[`ui.js`](../ui.js)（`/state` 下发 `interval` 与 SSE `interval` 事件）、[`client.js`](../client.js)（面板显示当前自适应间隔）
  - **实现补充**：`reviewEverySteps` 保持基准；连续 `adaptiveIntervalExpandAfter`（默认 2）次无问题后倍率 ×1.5、上限 3× 基准，出现 `major`/`blocker` 收紧到 0.5× 基准（至少 1 步），收紧后一次无问题回到 1×；`stuck` 与计划模式优先级不变。手动修改基准间隔、切换顾问路由会重置倍率与连续计数；新用户消息取消已拉长的倍率但保留收紧态。`adaptiveInterval: false` 关闭自适应。

- [x] **NEXT-14 按价格换算金额并告警**（v0.10.0）
  - **位置**：[`pricing.js`](../pricing.js)（`normalizeModelPricing`、`lookupModelPrice`、`estimateCallCostUsd`、`formatCostUsd`）、[`state.js`](../state.js)（`recordAdvisorUsage` / `usageLine`）、[`runner.js`](../runner.js)（`refreshTaskBudget`）、[`index.js`](../index.js)、[`tools.js`](../tools.js)、[`ui.js`](../ui.js)、[`client.js`](../client.js)、[`prompts.js`](../prompts.js)
  - **实现补充**：预设新增 `modelPricing`（美元 / 每百万 token，`input` / `output` / 可选 `cachedInput`，兼容 `cacheRead` 别名）与 `maxTaskCostUsd`（兼容 `maxTaskCost`）。路由匹配按 `provider/model` → `model` → `provider/*` → `*` 的大小写不敏感优先级；估算遵循 DSH `TokenUsage` 契约（`inputTokens` 为未缓存输入，`cacheReadTokens` 单独计费；未配置缓存价时按输入价计；缓存写入按输入价计）。未配置价格的调用不估算，`recordAdvisorUsage` 记录 `pricedCalls` / `unpricedCalls` / `costUsd`，`usageLine` 仅在至少一个调用计价时追加 `, ~$X`（部分未计价带 `*`），未定价行为与 v0.9.0 输出逐字节一致。达到 `maxTaskCostUsd` 时与 `maxTaskTokens` 一样暂停自动审阅、拒绝 `consult_advisor`、各提醒一次，提示文案区分费用上限（中英文），`/state` 下发 `maxTaskCostUsd` 与预算 `reason`/金额字段；Hydration 同时按两个上限重算暂停状态。预算提示从 `state.budgetReason` 或 `budgetSignature` 读取原因，修复仅 runner 更新签名导致 hydration 后提示退化为 token 文案的问题。

- [x] **NEXT-16 用户直接问顾问（侧边对话）**（v0.10.0）
  - **位置**：[`sidechat.js`](../sidechat.js)、[`index.js`](../index.js)（`createSideChat` 接线与运行时控制）、[`ui.js`](../ui.js)（`GET/POST /api/advisor-mode/chat`）、[`client.js`](../client.js)（弹窗设置/追问顾问双标签页）
  - **实现补充**：独立系统提示词禁止输出 `<verdict>` / `<requirements>` 或只回 `NO_CONCERNS`；请求带主对话最新转录稿、锚定需求、按 `round` 引用的历史建议正文、工作区脏时附带的只读 diff、以及上限 20 条的侧边对话历史（提问 ≤ 2000 字）。复用 `runAdvisor` 与 `redactSecrets`，支持 `fallback` 备用路由。不写主对话、不触碰 `dirty` / 步数 / 错误连击 / 配额 / 审阅统计 / 建议历史 / 需求 / live 状态；只把用量（含费用估算）计入任务账本并更新轻量持久化（不落盘侧边对话正文）。同一任务同一时刻仅一个侧边提问；`clear: true` 清空、`cancel: true` 或连接关闭中止。HTTP 路由与其它写接口一致的 loopback + same-origin + JSON 校验。前端草稿从 store 的预填状态派生，用户编辑时消费预填；本地对话状态在状态轮询/完整加载间保留，并用序列号防止较旧的 GET 覆盖较新的问答。

- [x] **NEXT-15 对建议表态：采纳 / 忽略 / 追问**（v0.10.0）
  - **位置**：[`index.js`](../index.js)（`decideFeedback`）、[`verdict.js`](../verdict.js)（`dismissChecksForRound`、`adoptionSummary.dismissed`）、[`history.js`](../history.js)（持久化 `userAction` / `userActionAt` 元数据）、[`prompts.js`](../prompts.js)（`createFeedbackUserMessage`）、[`ui.js`](../ui.js)（`POST /api/advisor-mode/feedback`）、[`client.js`](../client.js)（已结算 `consult_advisor` 卡片、审阅历史条目与 Dock 建议横幅）
  - **实现补充**：Host 侧用 `agent.followup`（不可用时降级 `agent.steer`）写入真正由用户发出的消息（`source.kind === 'user'`）：采纳请求主模型按该轮建议处理（嵌入脱敏后的摘要），忽略告知主模型无需修改并继续。忽略会解除该轮 `unresolvedBlockerRound` 的强制交付复检、将该轮待处理检查标为 `dismissed`（不再计为待处理/未处理阻断，也不进入采纳率分母）；两种表态都会把需求清单标为可能过期。用户消息先通过队列写入并确认成功，之后才修改表态、解除门禁与持久化——投递失败时状态保持不变。表态写回审阅条目并通过 SSE `reviews` 与持久化元数据保存；客户端在本地表态后防止并发轮询把旧状态写回。`advisor_select` 等既有工具不变。

- [x] **NEXT-17 窗口在后台时发系统通知**（v0.10.0）
  - **位置**：[`client.js`](../client.js)（`maybeNotify`、`setNotificationsEnabled`、设置面板开关与 `localStorage`）、[`runner.js`](../runner.js)（live 状态附 `breakerTripped` / `timedOut`，摘要脱敏）
  - **实现补充**：仅在开关开启、`document.hidden`、浏览器已授予权限、事件新鲜（30 秒内）且命中 `blocker` 建议 / 熔断（`breakerTripped`）/ 超时（`timedOut`）时通知；按 `kind + updatedAt + round + severity` 去重（每会话上限 200 个键），重复的 live 事件或 SSE 初连的旧状态不会重复弹窗。权限只在用户点击开关时申请，开关持久化在 `localStorage['dsh-advisor-mode:notifications']`，对不支持/被拒绝的环境给出状态文案；通知文案跟随 DSH 界面语言。

- [x] **NEXT-18 导出审阅报告**（v0.10.0）
  - **位置**：[`report.js`](../report.js)（`buildReviewReport`、`buildReportData`、`safeReportFilename`）、[`git.js`](../git.js)（`collectDiffStat`）、[`ui.js`](../ui.js)（`GET /api/advisor-mode/report`）、[`index.js`](../index.js)（`exportReport`）、[`tools.js`](../tools.js)（`advisor_models({ includeReport: true })`）、[`client.js`](../client.js)（弹窗底部「导出报告」）
  - **实现补充**：报告含基本信息、锚定需求清单（复选框、状态、用户固定标记）、审阅记录表（轮次、触发/类型、级别、用户表态、Token、耗时、摘要）、采纳统计与检查明细、工作区 `diff --stat`（未跟踪文件清单）。全部内容经 `redactSecrets` 并按 64 KB 截断；采纳率直接由实时 `checks[]` 计算（忽略项不进入分母），并列出每条检查的处理状态；代码围栏会按 diff 中出现的反引号长度自动加长。站点侧文件名清洗，防目录穿越。运行时加载时实时采集各改动工作树的 `diff --stat`（5 秒超时），未加载时回退到持久化轻量历史；输出 `text/markdown` 或 `format=json`，`download=1` 时附 `content-disposition`。前端按当前界面语言请求报告并在浏览器支持时触发 `.md` 下载；`advisor_models` 未传 `includeReport` 时输出保持不变。

## v1.0.0 · 解耦开放与工程化基建

目标：脱离 `advisor` 单一预设绑定，建立可量化的提示词评测与宿主兼容性防护，并用滚动摘要替代中间省略。新增/拆出的模块：`core.js`（独立运行时）、`trust.js`（供应商分级信任）、`summary.js`（滚动摘要）、`scripts/eval/`（离线评测）及 `types/ambient.d.ts`（类型检查环境声明）。

- [x] **NEXT-21 顾问能力不再绑定 advisor 预设**（v1.0.0）
  - **位置**：[`core.js`](../core.js)、[`index.js`](../index.js)、[`state.js`](../state.js)、[`ui.js`](../ui.js)、[`client.js`](../client.js)、[`package.json`](../package.json)、[`cordis.patch.yml`](../cordis.patch.yml)、[`scripts/check-preset.mjs`](../scripts/check-preset.mjs)
  - **实现补充**：运行时拆为独立插件 `core.js`（`name = 'advisor-core'`、`inject = ['tools']`），经 `package.json` 的 `exports["./core"]` 导出为 `@fuyu1993/dsh-advisor-mode/core` 并列入 `files`；任意预设只需在 `plugins:` 末尾追加一行 `name: '@fuyu1993/dsh-advisor-mode/core'` 即可启用顾问。`index.js` 保留为向后兼容入口（`name = 'advisor-mode'`、`inject = []`：`hostUi: true` 时挂 Host UI，否则委派给 core）。`cordis.patch.yml` 的 `advisor` 预设保留为「Standard + 顾问」，其顾问行改挂 `./core`；`check-preset` 将根名与 `/core` 都识别为自身行，并校验 `.` 与 `./core` 导出目标文件存在。`state.js` 新增运行时实例注册表（`registerRuntimeInstance` / `hasActiveRuntimeSession`）：每个已挂载 core 注册 `{ controls, defaults, hasSession(rootId) }`，`getRuntimeControls(rootId)` / `getRuntimeDefaults(rootId)` 优先返回拥有该会话的实例（无 `rootId` 时保持旧单槽位语义）。`ui.js` 通过 `agentPresets.inspectCompositions()` 识别所有挂载了顾问运行时的预设（`ADVISOR_MODULE_NAMES`），`/state` 新增 `advisorPresets` / `preset`，`active` 对任意挂载核心的预设或运行时已观测到的会话为真；全部写路由按 `rootId` 查找 controls。`client.js` 保存 `knownAdvisorPresets`，`sessionStatus` 在响应 preset 与当前一致时信任 Host 的 `active`。测试：`test/core-events.test.mjs`（含多实例隔离、默认值随实例释放、PTC 预设识别与回退）与 `test/client-v100.test.mjs`（客户端 `advisorPresets` 识别）。

- [x] **NEXT-22 对外发出审阅事件**（v1.0.0）
  - **位置**：[`runner.js`](../runner.js)（`buildReviewedEvent`、`executeReview`）、[`README.md`](../README.md)
  - **实现补充**：`executeReview` 在**真正结算**后调用 `ctx.emit('advisor/reviewed', payload)`——被中断、被取代、不可用、空截断的调用不发事件；侧边对话与滚动摘要调用不触发。载荷仅含元数据：`sessionId`、`kind`、`severity`、`checks[]`（数组/对象为新副本，`target` / `path` / `reason` 经 `redactSecrets` 脱敏并裁剪）、`usage`（token 数字与已计价时的 `costUsd`）、`round`、`noConcerns`、`provider`、`model`、`usedFallback`、可选 `restricted` 与 `trigger`、`durationMs`、`at`；**不含**对话正文、工具输出、Diff、需求原文、顾问回复或摘要。监听器抛错被 try/catch 吞掉，不影响审阅结算或工具返回。README 已写明契约与订阅示例。

- [x] **NEXT-20 按供应商分级信任**（v1.0.0）
  - **位置**：[`trust.js`](../trust.js)、[`runner.js`](../runner.js)、[`sidechat.js`](../sidechat.js)、[`core.js`](../core.js)、[`ui.js`](../ui.js)、[`client.js`](../client.js)、[`tools.js`](../tools.js)
  - **实现补充**：新增 `untrustedProviders`（默认 `[]`，大小写不敏感，上限 64 条 × 200 字），规则支持 `*`、裸供应商 id、`provider/*`、`provider:*`、精确 `provider/model`（按第一个 `/` 切分，兼容 OpenRouter 等模型 id 含 `/` 的情况）与 `provider/model前缀*`。命中的路由（以**实际调用路由**为准）：不运行 git 探测、不附带 diff / 未跟踪摘录 / 仓库规则文件 / 改动类型侧重点 / 图片，改为在请求末尾附受限说明；`runAdvisor` 以 `allowImages: false` 双层兜底。主备切换按新路由重新判定：可信主 → 受限备用必剥离已采集证据与图片并重建请求；受限主 → 可信备用（`withEvidence` 时）惰性补采证据并重算侧重点与图片；同一信任等级沿用同一请求体保持前缀缓存。受限路由**不提交** `reviewedSnapshots`，下一次可信审阅仍拿到完整 diff。`sidechat.js` 主路由与 fallback 同样遵守。`/api/advisor-mode/state` 与 `/select` 下发 `restricted`、`fallbackRestricted`、`untrustedProviders` 并在模型目录中标记受限模型；实时状态、历史条目、`consult_advisor` 与 `advisor_models` 输出带 `restricted` 标记与说明；`client.js` 在胶囊、模型列表、设置弹窗、侧边对话与运行中状态条显示「受限 / Restricted」徽标与提示。测试：`test/trust.test.mjs`（真实 git 仓库验证受限路由收不到 diff/仓库规则/图片、双向切换、粘性 fallback 与快照隔离、侧边对话一致性、/state 与 /chat 字段）与 `test/client-v100.test.mjs`（受限徽标渲染及 fallback 恢复 / 切换模型后清除）。

- [x] **NEXT-24 类型检查与 DSH 兼容性矩阵**（v1.0.0）
  - **位置**：[`tsconfig.json`](../tsconfig.json)、[`types/ambient.d.ts`](../types/ambient.d.ts)、[`package.json`](../package.json)、[`runner.js`](../runner.js)、[`git.js`](../git.js)、[`sidechat.js`](../sidechat.js)、[`summary.js`](../summary.js)、[`tools.js`](../tools.js)、[`client.js`](../client.js)、[`.github/workflows/ci.yml`](../.github/workflows/ci.yml)、[`.github/workflows/dsh-compat.yml`](../.github/workflows/dsh-compat.yml)、[`.github/workflows/publish.yml`](../.github/workflows/publish.yml)
  - **实现补充**：`tsconfig.json` 启用 `allowJs` + `checkJs` + `noEmit`（`module: NodeNext`、`strict: false`、`types: ['node']`，`DOM` lib 供客户端代码使用）；`types/ambient.d.ts` 声明 `@deepseek-ai/dsh-tools/pipeline` 的 `AgentToolRegistry` 与 `Window.__ModuleLoader__` / `__dshAdvisorStore`。通过 JSDoc 标注（`RunAdvisorResult`、`ExecuteReviewParams`、`ReviewResult`、`BuiltRequest`、`RepositoryEvidenceOptions` 等）与少量类型注释，`npm run typecheck`（TypeScript 5.9）清零全部检查错误；`typescript` 与 `@types/node` 仅列入 `devDependencies`，发布包运行时仍零依赖。CI 新增 `typecheck` job（`npm install --ignore-scripts` 后执行 `npm run typecheck`）；`publish.yml` 改用 `npm test` + typecheck；新增 `.github/workflows/dsh-compat.yml`：每日 UTC 02:00 定时与手动触发，按 `latest` / `next` 两个 npm 标签解析版本并安装，运行 `npm test` 与 `check:preset`，失败时通过 `actions/github-script` 创建或按版本去重评论带 `dsh-compat` 标签的 issue。

- [x] **NEXT-23 离线评测：回放会话对比模型与提示词**（v1.0.0）
  - **位置**：[`scripts/eval/schema.mjs`](../scripts/eval/schema.mjs)、[`scripts/eval/record.mjs`](../scripts/eval/record.mjs)、[`scripts/eval/replay.mjs`](../scripts/eval/replay.mjs)、[`test/fixtures/eval/`](../test/fixtures/eval)、[`test/eval.test.mjs`](../test/eval.test.mjs)、[`package.json`](../package.json)（`eval:offline`）
  - **实现补充**：样本为脱敏会话 `messages` + 人工标注 `expected`（`shouldFlag` / `minSeverity` / `mustMention` / `expectedChecks` / `notes`）；仓库内置 4 个样本（缺失需求 blocker、并发竞态 major、干净改动无误报、长上下文关键约束）供离线冒烟与 NEXT-13 对比。`record.mjs` 必须带 `--consent`，否则以状态码 2 拒绝；输出前经 `redactSecrets`、本机用户路径归一为 `/workspace`、默认移除图片（`--keep-images` 保留）。`replay.mjs` 复用真实请求组装（`transcriptEntries` → `redactSecrets` → `fitTranscript` / `fitTranscriptWithSummary`）与真实解析（`parseAdvisorReply`、`isNoConcerns`），后端可注入：默认 `mock` 确定性离线（仅冒烟），`openai-compat` 仅在显式 `--backend openai-compat --live --model …` 且设置 `EVAL_API_BASE` / `EVAL_API_KEY` 时启用，测试路径零网络。指标：`recall`（检出率）、`missRate` / `silentMissRate`（误放行率）、`falsePositiveRate`（误报率；干净样本上的 minor 单列 `minorOnClean`，`--strict-minor` 计入误报）、`verdictParseRate`、token 总量 / 均值 / 缓存命中率、耗时 total / avg / p50 / p95、多轮样本的 `prefixStability`。回放默认上下文窗口 16k（`--context-window` 可覆盖）以触发长样本裁剪；`--rolling-summary` 复用运行时同一个 `planSummaryAdvance` 规划器并在多轮 `turns` 间传递上一轮摘要，使前缀稳定度反映真实的边界复用。报告结构 `{ schemaVersion, runAt, variant, summary, cases }`，`--out` 写 JSON；`--compare <baseline> --fail-on-regression` 在 recall 下降、误报率或 token 上升超阈值时退出非零。

- [x] **NEXT-13 用滚动摘要代替「中间省略」**（v1.0.0）
  - **位置**：[`summary.js`](../summary.js)、[`transcript.js`](../transcript.js)（`fitTranscriptWithSummary`、`transcriptBudgetOf`）、[`runner.js`](../runner.js)、[`core.js`](../core.js)、[`test/summary.test.mjs`](../test/summary.test.mjs)
  - **实现补充**：配置 `rollingSummary`（默认 `false`，先经 NEXT-23 评测后再决定是否默认开启）、`summaryModel`、`summaryMaxChars`（4000）、`summaryMaxOutputTokens`（800）、`summaryMinAdvance`（6）。`planSummaryAdvance` / `desiredCoveredCount` 以保留最近 `SUMMARY_TAIL_FRACTION`（0.55）预算的尾部为目标计算需覆盖的最早条目数；旧摘要有效且其覆盖条数仍 ≥ 目标或新覆盖不足 `summaryMinAdvance` 时直接复用（零额外调用），否则仅把新增覆盖区间（`<earlier-summary>` + 新条目）交给摘要模型增量更新。`entriesFingerprint` 对覆盖前缀做 SHA-256，压缩重写历史导致指纹不符时旧摘要自动失效并重建。摘要请求经 `runAdvisor` 发送、仅含脱敏对话文本（不带图片、diff、仓库规则），按 `summary` 记入用量台账与费用预算，不计入审阅次数、不触发 `advisor/reviewed`；预算暂停时不发起摘要；连续失败 2 次冷却 5 分钟，期间与失败时审阅自动退回原有折叠 / 省略标记，不生成空摘要。`fitTranscriptWithSummary` 用一条 `rolling summary` 合成条目替换被覆盖前缀（保留被覆盖条目的图片给受信任的视觉路由，仍受 `MAX_FORWARDED_IMAGES` 上限约束）。摘要只保存在任务内存 `state.rollingSummary`，不落盘。测试覆盖纯函数、复用 / 增量更新、失败降级、冷却、独立 `summaryModel`、受限路由、图片、压缩失效、「已能原样放下时不摘要」、合成摘要条目不因兜底裁剪丢失、中断 / 被取代不计失败且被取代不记账、以及 failover 重建时摘要请求发往备用路由。

---

## v1.1.0 ~ v1.2.0 · 真正解耦：Host 级跨预设能力（DECOUPLE-1 ~ DECOUPLE-9）

> **背景与架构依据（已对照 DSH 0.3.0-rc.2 源码确认）**：  
> `v1.0.0`（`NEXT-21`）只完成了代码与子路径导出层解耦（拆出 `core.js` 与 `./core`），但运行时仍要求挂载在某个 preset 的 `plugins:` 下，因此默认装配仍绑定在克隆了 Standard 全部 24 条插件的 `preset-advisor`（「顾问模式」）里——用户在 Standard / PTC / Minimal 预设下依然看不到也无法直接开启顾问。  
>
> DSH 0.3 官方已提供成熟的 **Host 级跨预设、按 Agent 动态开关** 原语（参考 `@deepseek-ai/dsh-agent-team`、`@deepseek-ai/dsh-tool-agent-team`、`@deepseek-ai/dsh-repeat-tool-reminder` 与 `@deepseek-ai/dsh-system-prompt`）：
> - **Host 级一次挂载**：放在 `cordis.patch.yml` 顶层即可覆盖 Standard、PTC、Minimal、Cordis 及任意自定义预设（`tool-registry-ptc` 不隔离 `tools`，同样继承 Host 级 `AgentToolRegistry`）；
> - **按 Agent 动态工具集**：`AgentToolRegistry`（`@deepseek-ai/dsh-tools/pipeline`）为未开启会话设置 `[]`，零工具 schema 暴露；
> - **按 Agent 动态系统提示词**：`ctx.systemPrompt.section({ text: ({ agent }) => enabled(agent) ? MODE_PROTOCOL : '', retirement: '…' })`，未开启会话返回空串（零 token、零 KV-cache 污染，且对 `chat` 等 `complete: true` 预设安全不报错），中途关闭时自动发送 `retirement` 退场提示；
> - **历史会话兼容约束**：`dsh-agent-preset-registry` 在恢复会话时若找不到已记录的 `agentPreset: 'advisor'` 会抛出 `agent-preset/not-found`，因此 `preset-advisor` 需经 `v1.1.0` 过渡后再在 `v1.2.0` 彻底移出默认装配。

- [x] **DECOUPLE-1 独立会话/全局「启用开关」与预设策略语义**（v1.1.0）
  - **位置**：[`state.js`](../state.js)、[`core.js`](../core.js)、[`ui.js`](../ui.js)
  - **问题**：目前「是否启用顾问」隐式依赖「会话是否处于挂载了 `./core` 的预设 + 是否选了模型」，无法表达「在 Standard / PTC / Minimal 上默认关闭、按需一键开启」，也无法在不清空已选模型的前提下临时关停顾问。
  - **方案**：
    - 在 `~/.dsh/advisor-mode.json` 明确启用状态与默认模型的关系（支持显式 `enabled: boolean` 并保留已选模型，同时向后兼容旧版偏好文件结构）。
    - 新增 Host 级配置：`defaultEnabled`（默认 `false`，安装插件不改变未开启会话行为）、`excludedPresets`（默认 `['chat']`，避免污染纯聊天 / `complete: true` 预设；用户可按需配置放开）。
    - 统一 `isAdvisorEnabled(rootId, presetId)` 判定优先级：会话显式开关 > 全局默认开关 > `defaultEnabled`；子代理始终不独立开启（延续 `FIX-4`）。
    - 历史兼容：已有 `agentPreset === 'advisor'` 的旧会话默认视为启用（除非该会话显式关闭）。

- [x] **DECOUPLE-2 将 `core.js` 升级为 Host 级跨预设运行时并补齐零开销守卫**（v1.1.0）
  - **位置**：[`core.js`](../core.js)、[`index.js`](../index.js)、[`state.js`](../state.js)
  - **问题**：`core.js` 目前按「挂在单一 preset 内」假设运行，钩子未做会话级启用前置拦截，且未对 Host 级跨预设事件路由与重复挂载做防护。
  - **方案**：
    - 支持 Host 级单实例运行（`inject = ['tools']`，按需读取 `systemPrompt` / `agents`，兼容无完整服务的测试 harness），并保持向后兼容在自定义 preset 内单独挂载 `./core`。
    - 所有生命周期钩子（`agent/pre-step`、`agent/turn-stopping`、`tools/pre-execute`、`tools/execute`、`agent/inbox/inserted`、`session/event`）入口统一加 `isAdvisorEnabled(agent)` 守卫：未开启会话**零状态分配、零 git 探测、直接放行 `next()`**。
    - 对照 DSH 0.3 `dsh-tool-agent-team` 与 `dsh-repeat-tool-reminder` 核对事件订阅选项（如 `session/event` 的 `{ global: true }`），确保跨所有预设都能可靠收到 `model/selection`、`compaction/*` 与工具/步骤事件。
    - 增加双挂载防重保护（进程级/上下文级去重标记）：即使旧配置同时在 Host 级与自定义 preset 挂载 `./core`，也不会重复注册工具或触发双倍审阅。

- [x] **DECOUPLE-3 全部顾问工具与系统提示词改为按 Agent 动态隔离**（v1.1.0）
  - **位置**：[`tools.js`](../tools.js)、[`core.js`](../core.js)、[`prompts.js`](../prompts.js)
  - **问题**：目前仅 `consult_advisor` 走了 `AgentToolRegistry`，`advisor_select` 与 `advisor_models` 仍通过 `ctx.tools.register` 全局暴露；`systemPrompt.section` 也仍是静态字符串 `MODE_PROTOCOL`。直接升到 Host 级会把工具 schema 和协议文案塞进所有未开启顾问的会话，污染 KV 缓存。
  - **方案**：
    - 将**全部 3 个工具**（`consult_advisor`、`advisor_models`、`advisor_select`）统一纳入 `AgentToolRegistry`（`ctx.tools.include(registry)`）：
      - 未开启顾问或子代理：`[]`（完全隐藏，零 schema 注入）；
      - 已开启且为 `on_demand` / `hybrid`：`['consult_advisor', 'advisor_models', 'advisor_select']`；
      - 已开启且为 `proactive`：`['advisor_models', 'advisor_select']`；
      - 工具执行期保留双层守卫，拒绝未开启会话调用。
    - 开启、关闭或切换介入模式时立即遍历 `ctx.agents.list()` 同步刷新工具集（监听 `agent/created`、`agent/disposed` 及配置变更事件）。
    - `ctx.systemPrompt.section` 改为动态函数 + `retirement` 退场提示：
      - `text: ({ agent }) => isAdvisorEnabled(agent) ? MODE_PROTOCOL : ''`
      - `retirement: 'Advisor mode has been turned off for this session. Its instructions no longer apply.'`
    - 确认 `chat`（`complete: true`）与 `ptc`（`tool-registry-ptc`）预设下工具注册与提示词装配均正常工作。

- [x] **DECOUPLE-4 重构 `ui.js` 状态与写接口，脱离 `advisorPresets` 白名单绑定**（v1.1.0）
  - **位置**：[`ui.js`](../ui.js)、[`state.js`](../state.js)
  - **问题**：`/api/advisor-mode/state` 目前依赖 `advisorPresetsOf` 扫描 `agentPresets.inspectCompositions()` 判定 `active`，导致 Standard / PTC / Minimal 返回 `active: false`，前端隐藏所有入口。
  - **方案**：
    - `/api/advisor-mode/state` 拆清语义字段：
      - `available: boolean`（Host 级运行时已加载且当前预设不在 `excludedPresets` 内，Standard / PTC / Minimal / Cordis 均为 `true`）；
      - `enabled: boolean`（当前会话/全局是否实际开启了顾问）；
      - `hostMounted: boolean`（标识当前是否为 Host 级跨预设挂载模式）；
      - 保留 `active` 与 `advisorPresets` 字段兼容既有调用方。
    - `/api/advisor-mode/select` 支持显式切换 `enabled: true | false`（关闭时不抹掉已选模型，下次一键开启即恢复），写入后触发运行时 `syncAllAgents()` 并经 SSE 推送 `config` 事件。

- [x] **DECOUPLE-5 改造前端 `client.js`：任意预设一键开关与低干扰入口**（v1.1.0）
  - **位置**：[`client.js`](../client.js)、[`locale/zh.json`](../locale/zh.json)、[`locale/en.json`](../locale/en.json)
  - **问题**：前端仅在 `knownAdvisorPresets.has(reactivePreset)` 为真时显示顾问入口，切到 Standard / PTC / Minimal 后完全不可见。
  - **方案**（参考 `dsh-client-ui-agent-team` 体验）：
    - **输入框模型菜单（`conversation.input.model.options`）**：在所有 `available` 预设（Standard / PTC / Minimal / Cordis / 自定义）中固定展示「顾问 / Advisor」入口与当前状态（已关闭 / 模型名·模式），点击打开配置与开关面板。
    - **新任务首页（`conversation.hero.options`）**：在任意 `available` 预设下提供轻量开关/选型胶囊（未开启时低干扰展示，开启后展示模型与模式）。
    - **会话标题栏（`conversation.session.header.actions`）**：仅当当前会话**已开启顾问**（或处于运行/有未读建议态）时显示实时状态胶囊，不干扰未开启顾问的普通会话；未开启时仍可随时从模型菜单或 `/advisor` 中途开启。
    - **配置面板顶部新增显式开关**（「为本会话启用顾问」/「新对话默认启用」）：对话进行中关闭顾问时给出温和提示（类似 Agent Teams：提示关闭后停止顾问工具与协议指令、可能影响后续提示词缓存复用）。
    - **`/advisor` 斜杠命令**：任意 `available` 预设可用，支持直接选模型并自动开启，或快速关闭当前会话顾问。

- [x] **DECOUPLE-6 重构 `cordis.patch.yml`：Host 级默认装配与 `preset-advisor` 平滑退场**（v1.1.0 → v1.2.0）
  - **位置**：[`cordis.patch.yml`](../cordis.patch.yml)、[`index.js`](../index.js)、[`scripts/check-preset.mjs`](../scripts/check-preset.mjs)、[`package.json`](../package.json)
  - **问题**：`cordis.patch.yml` 仍克隆了 Standard 全部 24 条插件来定义 `preset-advisor`，既造成「只能进顾问模式」的错觉，又带来随 DSH 升级持续漂移的维护负担；但直接删除 `preset-advisor` 会让历史 `agentPreset: 'advisor'` 会话恢复时报 `agent-preset/not-found`。
  - **方案（分两步落地）**：
    - **v1.1.0（平滑过渡）**：
      - 在 `cordis.patch.yml` 顶层（Host 级）挂载 `advisor-core`（`@fuyu1993/dsh-advisor-mode/core`，`defaultEnabled: false`）与 `advisor-mode-api`（`hostUi: true`）。
      - `preset-advisor` 内部**移除**重复的 `advisor` 插件行（由 Host 级 `advisor-core` 统一服务，避免双重挂载），并在 `description` 标明「兼容过渡预设（已弃用）：现可在标准 / PTC / 极简模式中直接开启顾问」。
    - **v1.2.0（彻底移除预设绑定）**：
      - 从默认 `cordis.patch.yml` 彻底移除 `preset-advisor`（彻底告别 24 条 Standard 克隆清单与漂移问题），仅保留 Host 级运行时与 Host UI 两行。
      - 将历史 `advisor` 会话兼容声明移至独立可选文件 `legacy-preset.patch.yml`，并在升级指南说明如何按需启用以恢复旧会话。
      - `scripts/check-preset.mjs` 与 CI 转为校验 Host 级挂载契约、导出路径及 DSH 0.3 核心服务（`tools`、`systemPrompt`、`AgentToolRegistry`）兼容性。

- [x] **DECOUPLE-7 跨预设自动化回归测试与 DSH Desktop 实机验收**（v1.1.0 / v1.2.0）
  - **位置**：[`test/`](../test/)（新增 `test/host-decouple.test.mjs`，更新 `test/core-events.test.mjs`、`test/ui.test.mjs`、`test/client-v100.test.mjs`）
  - **验证清单**：
    - **零污染验证**：Host 级挂载后，未开启顾问的 Standard / PTC / Minimal 会话 `AgentToolRegistry` 工具集为 `[]`、`systemPrompt` 为 `''`、所有 hook 零触发、不写 `stateOf`、不运行 git。
    - **动态开关验证**：对话前开启、对话中途开启、对话中途关闭（工具即时移除 + 触发 `retirement`）、关闭后重开、切换 `on_demand` / `proactive` / `hybrid` 实时同步工具集。
    - **多预设并发隔离验证**：同一 Host 下 Standard（开启，模型 A）、PTC（关闭）、Minimal（开启，模型 B）三个会话并发互不串态。
    - **双挂载防重与 `chat` 安全验证**：Host + 自定义 preset 同时挂载不重复审阅；`chat`（`complete: true`）预设装配不报错。
    - **Desktop 实机验证**：在 DSH Desktop 0.3 实测 Standard / PTC / Minimal / Chat 四个内置预设的 UI 入口、一键开关、工具调用、自动巡检、侧边对话与历史 `advisor` 会话恢复。

- [x] **DECOUPLE-8 文档、配置 Schema 与升级迁移指南**（v1.1.0 / v1.2.0）
  - **位置**：[`README.md`](../README.md)、[`docs/DETAIL.md`](../docs/DETAIL.md)、[`core.js`](../core.js)、[`package.json`](../package.json)、[`locale/zh.json`](../locale/zh.json)、[`locale/en.json`](../locale/en.json)
  - **方案**：
    - 更新插件定位与介绍文案：从「包含标准模式全部工具的顾问模式预设」改为「适用于 DSH 任意预设（Standard / PTC / Minimal / 自定义）的跨预设顾问插件」。
    - 为 `core.js` 补齐符合 DSH 0.3 规范的 `Config` schema（可选，兼容无 schemastery 独立运行环境，便于 `cordis_inspect` 检查）。
    - 补充 `defaultEnabled` / `excludedPresets` 配置文档与 `v1.0.0 → v1.1.0 → v1.2.0` 迁移说明（含历史 `advisor` 会话恢复指引）。
  - **v1.1.0 实现说明**：README / DETAIL / locale / package.json 已更新为「跨预设顾问插件」定位并补齐 `defaultEnabled` / `excludedPresets` 文档与启用判定语义；`docs/OPTIMIZATION_CHECKLIST.md` 已记录进度。`core.js` 的可选 `Config` schema 留待到与 `cordis_inspect` 实测一起在后续版本补齐（当前 `core.js` 不在 DSH 内部解析 schemastery 的独立 Node 环境中强制依赖它）。

### v1.1.0 实现补充（已完成，2026-12-16）

- **DECOUPLE-1**：`state.js` 新增 `normalizeEnabled` / `normalizeExcludedPresets` / `isPresetExcluded` / `resolveAdvisorEnabled`；`resolveEffectiveConfig` 返回 `enabled / enabledScope / excluded / excludedPresets / defaultEnabled / globalEnabled`；`writeAdvisorPreference` 支持 `enabled / hasEnabled` 且全局写只清除与本次写入重叠的会话字段（空白会话的启用开关不会被全局模型修改误删）；旧偏好文件无 `enabled` 正常加载；`shared.js` 新增 `presetIdOfSession`。
- **DECOUPLE-2**：`core.js` 通过 `dsh.scope` 符号识别 Host 级挂载，`defaultEnabled` 在 Host 级默认 `false`；`resolvedFor(agent)` 不分配任务状态；六个生命周期钩子入口统一 `isAdvisorEnabled` 守卫（子代理共享已开启根任务的工作树追踪除外）；`session/event` 以 `{ global: true }` 订阅；`hostedMounts`（WeakMap，按 `ctx[Symbol.for('cordis.root')] ?? ctx.tools ?? ctx` 共享根上下文；`ctx.root` 在 Cordis 4.2 插件上下文中会抛 `cannot get property "root" without inject`，已在 2026-12-17 修正）防止重复挂载，Host 级优先；`controls.syncAllAgents(rootId)` 接入 `subscribeSessionEvents` 的 `config` 事件；关闭会话时中断在途调用并清理挂起提醒。Host 级优先，preset 先挂载时由 `standDown` 实际释放其工具/提示词/钩子/运行时注册。原 v1.0.0 的模块级 `consultGate` 单例改为 `registerAdvisorTools` 闭包内每实例 `toolGate`，同时修复了多预设挂载互相覆盖工具门控的隐患。
- **DECOUPLE-3**：`tools.js` 新增纯函数 `offeredToolsFor(isSubagent, enabled, intervention)`；当宿主有 `ctx.tools.include` 时全部 3 个工具注册进每实例 `AgentToolRegistry`（`@deepseek-ai/dsh-tools/pipeline`，普通 Node 测试环境回退到同契约的 `LocalAgentToolRegistry`），未开启/子代理为 `[]`、`proactive` 为 `advisor_models + advisor_select`、`on_demand/hybrid` 为全部 3 个；三个工具的执行入口均有双层守卫。`core.js` 的协议段改为动态 `text: ({ agent }) => enabled ? MODE_PROTOCOL : ''` 并附带 `retirement`，不设 `replacement` 以便 DSH 系统提示词服务在开关两个方向发出内置提示。
- **DECOUPLE-4**：`ui.js` 新增统一 `availabilityOf(ctx, …)` 供 `GET /state` 与 `POST /select`（含 `reset: true`）共用，Host 与非 Host 分支返回一致的 `available / enabled / active`，并正确识别子代理；Host 模式下 `/api/advisor-mode/state` 返回 `available / enabled / enabledScope / hostMounted / defaultEnabled / excludedPresets / globalEnabled`，`active` 兼容别名等于 `available`；`/api/advisor-mode/select` 支持 `enabled: boolean`（拒绝非布尔值，单独提交即可生效）并在写入/重置后调用 `syncRuntimeInstances(rootId)`；`sidechat.ask` 对关闭会话返回 409。
- **DECOUPLE-5**：`client.js` 增加 `offShort / onShort / enableForSession / enableForNewChat / defaultEnableNew / disableMidSessionWarn / cmdEnable / cmdDisable` 中英文案；`applyPatch` 尊重显式 `patch.scope`；空白会话的主开关与 `/advisor` 启停/选模型只写 `scope: 'session'`（不改全局默认），「新对话默认启用」复选框在所有 Host 模式下渲染并绑定 `(state.globalEnabled ?? state.defaultEnabled)`、变更写 `{ enabled, scope: 'global' }`；`sessionStatus` 在 Host 模式下对任意未排除预设返回 `available: true`，普通预设默认 `enabled: false`、历史 `advisor` 预设默认 `enabled: true`；`useAdvisorSession` 仅在 `enabled || running` 时建立 SSE 与轮询（关闭会话零定时器/零流）。输入框模型菜单在所有可用预设展示（已关闭时显示「已关闭」）；首页胶囊在可用预设下以 `data-disabled` 低干扰展示「顾问 · 已关闭」；标题栏胶囊 /「立即审阅」/ Dock 仅在已开启或运行时显示；配置面板顶部新增显式开关与「新对话默认启用」、对话中途关闭时弹出确认说明；选模型自动开启；`/advisor` 在所有可用预设可用并新增 `__enable__` / `__disable__` 项。
- **DECOUPLE-6（v1.1.0 部分）**：`cordis.patch.yml` 顶层新增 `advisor-core`（`defaultEnabled: false`、`excludedPresets: [chat]` 及全部原有配置）与 `advisor-mode-api`（`hostUi: true`）；`preset-advisor` 保留标准 24 条插件清单、移除自身 `advisor` 行并在 description 标注「兼容过渡预设（已弃用）」。`scripts/check-preset.mjs` 新增 Host 级挂载契约校验（顶层 core/api 行、`defaultEnabled: false`、`excludedPresets` 含 chat、兼容预设不重复挂载、`@deepseek-ai/dsh-tools/pipeline` 导出 `AgentToolRegistry`、`@deepseek-ai/dsh-system-prompt` 支持 `section` + `retirement`）。
- **DECOUPLE-7**：新增 `test/host-decouple.test.mjs`（并加入 `npm test`），覆盖启用优先级、模型保留、旧配置兼容、动态工具集、零工具/零提示词、子代理隔离、重复挂载、`/state` 与 `/select enabled`、前端 Host 模式一键开关/隐藏排除预设/对话中途关闭确认；`npm test`、`npm run typecheck`、`npm run check:preset` 全通过。DSH Desktop 实机 LLM 验收未在本环境自动执行（需重启 Desktop 加载新装配并由用户实测）。
- **DECOUPLE-8（v1.1.0 部分）**：`package.json` 版本 `1.1.0`、描述与 `locale/zh.json` + `locale/en.json` 定位更新；README 与 `docs/DETAIL.md` 已更新 Host 级架构、配置键、启用判定优先级与 v1.2.0 迁移说明。

### v1.2.0 实现补充（已完成，2026-12-16）

- **DECOUPLE-6（v1.2.0 部分）**：`cordis.patch.yml` 只保留顶层 `advisor-mode-api`（`hostUi: true`）与 `advisor-core`（`defaultEnabled: false`、`excludedPresets: [chat]` 及全部运行时配置）两行，彻底移除 `preset-advisor`（24 条 Standard 克隆清单不再出现在默认装配）。`preset-advisor` 声明原样迁入新的可选文件 `legacy-preset.patch.yml`（`preset-advisor` 24 条插件行、无自身顾问插件行、说明历史会话兼容用途），不在 `dsh.bundle.patch` 中自动加载；`package.json` 增加 `"./legacy-preset.patch.yml"` 导出与 `files` 条目。用户可按需用 `dsh --profile <name> --patch <绝对路径>`（CLI/自定义 profile）或把 `- insert:` 段追加到 `~/.dsh/profiles/desktop/cordis.patch.yml` / `~/.dsh/cordis.patch.yml`（Desktop/全 profile）启用旧会话兼容；不再需要时移除即可。运行时历史兼容逻辑（`presetId === 'advisor'` 默认开启、Host 模式前端回退、`advisorPresetsOf`）保留，不影响默认装配。
- **check:preset（v1.2.0 部分）**：`scripts/check-preset.mjs` 不再读取/比对 Standard 的 24 行清单；改为校验：默认 `cordis.patch.yml` 恰为两条 Host 行且 `advisor-core` 指向 `./core`、`defaultEnabled: false`、`excludedPresets` 含 `chat`、`advisor-mode-api` 为 `hostUi: true`、全文件无 `@deepseek-ai/dsh-agent-preset`；`legacy-preset.patch.yml` 仅一条 `preset-advisor`/`config.id: advisor`、有 plugins 列表且无自身 advisor 运行时行；`package.json` 的 `./core`/`.`/`./legacy-preset.patch.yml` 导出存在、`files` 含两个补丁与 `core.js`/`index.js`/`client.js`、`dsh.bundle.patch` 仅为 `./cordis.patch.yml`（零 `dependencies` 由 `v120-packaging.test.mjs` 断言）；以及 `@deepseek-ai/dsh-tools`、`@deepseek-ai/dsh-tools/pipeline`（`AgentToolRegistry`）、`@deepseek-ai/dsh-system-prompt`（`section(` + `retirement`）、`@deepseek-ai/dsh-agent-preset` 可解析。`.github/workflows/ci.yml` 的 job 名称改为 "Host mount & DSH 0.3 contract"（保留 job id `preset`），`dsh-compat.yml` 步骤描述同步更新。
- **DECOUPLE-7（v1.2.0 部分）**：新增 `test/v120-packaging.test.mjs`（第 23 个测试套件，纳入 `npm test`）：校验默认补丁仅 Host 两行/无 Standard 插件清单、legacy 可选文件结构与 24 行清单/无 advisor 运行时行、package exports/files/bundle 接线、并用假 DSH 安装（不含 `standard.patch.yml`）验证 `check-preset.mjs` 正例通过、缺少 `AgentToolRegistry` 或 `systemPrompt.section/retirement` 的负例非零退出且输出契约诊断。原有 22 个套件保持通过。DSH Desktop 实机 LLM 验收仍未在本机自动化执行（需重启 Desktop 并人工操作），此前 v1.1.0 实机项同样注明。
- **DECOUPLE-8（v1.2.0 部分）**：`package.json` 版本 `1.2.0`、描述与 keywords 更新；`locale/zh.json` 标题改为「顾问」；`README.md` 的「和标准模式的关系」「v1.2.0：移除默认预设与历史会话兼容」「从 v1.0 / v1.1 升级（v1.2.0）」「选择顾问模型的入口」「验证」等章节更新；`docs/DETAIL.md` 摘要与 v1.2.0 章节更新；`client.js` 少量文案去掉「标准模式」旧称；`index.js`/`core.js` 文件头注释更新。`core.js` 的可选 `Config` schema **明确延后**：`@deepseek-ai/schemastery` 需要在插件启动时同步校验，而现有配置有大量宽松/别名键，过严 schema 会拒绝既有用户配置，且本仓库保持零运行时依赖；缺失 `Config` 是 Cordis 支持路径，配置走 Host UI/API。

- **v1.2.2 修复记录（2026-12-17）**：顾问设置弹窗中模型列表不可见。实测 `/api/advisor-mode/state?providers=1` 正常返回 6 个 provider / 30 个模型；真实 DSH 0.3.0-rc.3 Web UI 截图中 DOM 有 19 个 `.dsh-adv-row`，但 `.dsh-adv-list` 被上方设置区挤到只剩 padding（约一行高）并裁切。修复为 CSS-only：`.dsh-adv-dialog` 固定 `height:min(88vh,760px)` + `overflow-y:auto` 兜底；`.dsh-adv-controls` 受限并可独立滚动（`max-height:min(36vh,260px)`、`min-height:min(110px,24vh)`、`overflow-y:auto`，子项 `flex-shrink:0`）；`.dsh-adv-list{flex:1 1 220px;min-height:min(200px,34vh);overflow-y:auto}`；head/tabs/search/error/foot `flex:none`；追问顾问页签 `.dsh-adv-chat-list` 同步撑满（`flex:1 1 0%;min-height:100px;max-height:none`）。`test/client.test.mjs` 新增 CSS 布局契约断言。Playwright（DSH rc.3 + 临时 DSH_HOME）实测：1280×900 列表高 226px、1280×768 / 1024×600 为 212px、800×480 为 175px 且对话框可滚动；1280×900 追问顾问消息列表 377px、发送按钮可见。`/advisor` 斜杠命令可作为安装前临时绕过。`package.json` 版本 `1.2.2`；README / DETAIL 已补说明。

- [ ] **DECOUPLE-9（按需评估）拆分独立 npm 包**（v1.2.0+ 评估池）
  - **说明**：完成 `DECOUPLE-1 ~ DECOUPLE-8` 后，运行时与用户体验均已彻底脱离「顾问模式」预设绑定（且 `./core` 已可独立导入）。是否进一步拆为多包取决于生态需求：
    - 若需去 `mode` 命名或供其他插件零 UI 依赖引用核心，再评估拆为 `@fuyu1993/dsh-advisor-core`（纯运行时内核）+ `@fuyu1993/dsh-advisor`（Host UI + Web Client 完整包），并将 `@fuyu1993/dsh-advisor-mode` 保留为过渡转发包。

---

## 版本排期路线（v0.7.3 ~ v1.2.0）

> `v0.7.3` 已完成（`OPT-1 ~ OPT-8`、`P3-1`、`P3-3`、`NEXT-19`），`v0.8.0` 已完成（`P3-2`、`FEAT-1 ~ FEAT-6`、`FEAT-8`），`v0.9.0` 已完成（`NEXT-1 ~ NEXT-5`、`NEXT-8`、`NEXT-9`、`FEAT-7`），`v0.10.0` 已完成（`NEXT-7`、`NEXT-11`、`NEXT-12`、`NEXT-14 ~ NEXT-18`），`v1.0.0` 已完成（`NEXT-13`、`NEXT-20 ~ NEXT-24`），`v1.1.0` 已完成（`DECOUPLE-1 ~ DECOUPLE-8` 的 v1.1.0 部分：Host 级跨预设运行时与一键开关），`v1.2.0` 已完成（移除默认 `preset-advisor` 克隆预设、可选 `legacy-preset.patch.yml`、Host 契约校验）。无剩余必做版本；暂缓 / 按需评估池：`NEXT-6`、`NEXT-10`、`DECOUPLE-9`。原则：**风险先清、先拆模块再堆功能、先质量内核再做交互、先兼容过渡再移除旧预设**。

```text
v0.7.3 收口与安全底线 (OPT-1~8, P3-1/3, NEXT-19)  ✅ 已完成
  │
  ▼
v0.8.0 拆分底座 + 控制力 (P3-2, FEAT-1~6, FEAT-8)  ✅ 已完成
  │
  ▼
v0.9.0 审阅质量内核 (NEXT-1~5, NEXT-8, NEXT-9, FEAT-7)  ✅ 已完成
  │
  ▼
v0.10.0 提速降本 + 人机交互 (NEXT-11/12/7/14, NEXT-16→15, NEXT-17/18)  ✅ 已完成
  │
  ▼
v1.0.0 解耦开放 + 评测基建 (NEXT-21/22/20/24/23/13)  ✅ 已完成
  │
  ▼
v1.1.0 真正解耦：Host 级跨预设能力 (DECOUPLE-1~8 的 v1.1.0 部分，保留旧 preset 兼容过渡)  ✅ 已完成
  │
  ▼
v1.2.0 彻底告别克隆预设 (移除默认 preset-advisor / 可选 legacy-preset.patch.yml / Host 契约)  ✅ 已完成
```

### Phase 1 · `v0.7.3`：收口修复、安全底线与 CI ✅ 已完成

目标：清掉已知小瑕疵，在继续加功能前先把外发隐私和 CI 门禁补齐。逐条实现与验证记录见上文 [v0.7.3 一节](#v073--收口修复安全底线与-ci)。

| 批次 | 条目 | 说明 |
|---|---|---|
| 1.1 前端修复 | `OPT-1` `OPT-2` `OPT-3` `OPT-4` `OPT-5` `OPT-6` | 集中在 `client.js`（少量涉及 `ui.js`），改动独立，可合并为单个 PR。 |
| 1.2 后端与清理 | `OPT-7` `OPT-8` `P3-1` | 并行化 `describeRoute`、优化 `fitTranscript` 滞回裁剪、清理死代码与主题 token。 |
| 1.3 安全与 CI | `NEXT-19` `P3-3` | 发送前内容脱敏优先落地；同步补上 GitHub Actions 自动跑 `npm test` 与 `check:preset`。 |

### Phase 2 · `v0.8.0`：模块拆分与基础控制力 ✅ 已完成

目标：在 `index.js`（原 2,624 行）继续膨胀前完成拆分，并补齐取消、拦截、Fallback 与预算护栏。逐条实现与验证记录见上文 [v0.8.0 一节](#v080--模块拆分与基础控制力)。

| 顺序 | 条目 | 关键依赖 / 说明 |
|---|---|---|
| 2.1 先重构 | `P3-2` ✅ | 拆分 `index.js`（→ `shared` / `prompts` / `transcript` / `git` / `runner` / `tools` / `gates`）并抽离与 `ui.js` 的重复逻辑。已在 `FEAT-*` 改动前完成。 |
| 2.2 核心干预 | `FEAT-1` ✅ `FEAT-2` ✅ `FEAT-3` ✅ | Dock 取消与手动审阅、`exit_plan_mode` 与高风险操作前检、备用路由自动降级。 |
| 2.3 预算与规则 | `FEAT-4` ✅ `FEAT-5` ✅ `FEAT-6` ✅ `FEAT-8` ✅ | Token 预算护栏、按阶段分层推理强度、增量 Diff 与可配预算/忽略、规则模板与可选仓库规则。 |
| 2.4 顺延 | `FEAT-7` ✅ | 审阅历史全文展开与轻量持久化顺延到 `v0.9.0` 与质量内核一起做（历史需要 `NEXT-1` 的结论级别字段）。**已在 v0.9.0 完成。** |

### Phase 3 · `v0.9.0`：审阅质量内核升级 ✅ 已完成

目标：把顾问从「纯文本提建议」升级为「有级别、有验证证据、可追踪需求与采纳闭环」。逐条实现与验证记录见上文 [v0.9.0 一节](#v090--审阅质量内核升级)。

| 顺序 | 条目 | 关键依赖 / 说明 |
|---|---|---|
| 3.1 结构化结论 | `NEXT-1` ✅ → `NEXT-2` ✅ | 先定 `<verdict>` 分级结构（`blocker/major/minor`）和 `checks[]`，再做工具执行的采纳匹配跟踪。 |
| 3.2 证据与触发 | `NEXT-4` ✅ `NEXT-5` ✅ `NEXT-8` ✅ | 自动附带测试/lint 退出码证据卡；按改动类型追加侧重点（复用 `FEAT-8` 模板）；补充更多风险提前触发信号。 |
| 3.3 需求防丢 | `NEXT-3` ✅ → `NEXT-9` ✅ | 先实现需求清单锚定，再做压缩后检查。`NEXT-9` 开工前需先确认 DSH `0.3.0-rc.1` 压缩插件触发的 hook 名称（已确认：`compaction/summary`、`compaction/end`）。 |
| 3.4 历史底座 | `FEAT-7` ✅ | 审阅历史全文展开与轻量持久化，为下一阶段交互卡片和报告导出打底（`v0.8.0` 顺延至此）。 |

### Phase 4 · `v0.10.0`：体验提速与人机交互 ✅ 已完成

目标：降低长任务等待体感，补全用户对顾问建议的直接交互和费用可视化。实现与验证记录见上文 [v0.10.0 一节](#v0100--体验提速与人机交互)。

| 顺序 | 条目 | 关键依赖 / 说明 |
|---|---|---|
| 4.1 速度与成本 | `NEXT-11` ✅ `NEXT-12` ✅ `NEXT-7` ✅ `NEXT-14` ✅ | 已实现：后台 `periodic` 巡检 + 快照结算、`NO_CONCERNS` 早停与 600 token 输出上限、自适应步数间隔、模型单价估算与 `maxTaskCostUsd` 费用告警。 |
| 4.2 交互闭环 | `NEXT-16` ✅ → `NEXT-15` ✅ | 已实现：弹窗「追问顾问」侧边对话（不写主对话、不影响门禁、计入用量）；卡片 / 历史 / Dock 的「采纳 / 忽略 / 追问」按钮通过 `agent.followup` 写入用户消息。 |
| 4.3 通知与导出 | `NEXT-17` ✅ `NEXT-18` ✅ | 已实现：后台 blocker / 熔断 / 超时系统通知（手势授权、去重、可关闭）；中英文脱敏 Markdown 报告导出（需求、审阅、表态、采纳、`diff --stat`）。 |

### Phase 5 · `v1.0.0`：解耦开放与工程化基建 ✅ 已完成

目标：脱离 `advisor` 单一预设绑定，并建立可量化的提示词评测与宿主兼容性防护。实现与验证记录见上文 [v1.0.0 一节](#v100--解耦开放与工程化基建)。

| 顺序 | 条目 | 关键依赖 / 说明 |
|---|---|---|
| 5.1 核心解耦与事件 | `NEXT-21` ✅ `NEXT-22` ✅ `NEXT-20` ✅ | 已实现：`core.js` 独立运行时与 `./core` 导出（任意预设一行挂载、多实例按会话路由、UI 经 `inspectCompositions` 识别）；`advisor/reviewed` 元数据事件契约（脱敏、不含正文、失败隔离）；`untrustedProviders` 分级信任（受限路由零仓库证据与图片、主备切换重判、快照隔离、面板标识）。 |
| 5.2 质量与兼容 | `NEXT-24` ✅ `NEXT-23` ✅ | 已实现：JSDoc `tsc --checkJs --noEmit` 清零（`npm run typecheck`）+ CI `typecheck` job + 每日 DSH `latest`/`next` 兼容性矩阵与自动开 issue；`scripts/eval` 录制（强制 `--consent`、脱敏、去路径）与回放（真实请求组装与解析、可注入后端、检出 / 误放行 / 误报 / token / 耗时 / 前缀稳定度指标、回归门禁、4 个内置样本）。 |
| 5.3 长上下文增强 | `NEXT-13` ✅ | 已实现：`summary.js` 增量滚动摘要（边界推进才更新、指纹失效重建、失败 / 冷却 / 预算暂停降级回省略标记、只发脱敏对话文本、计入用量但不计审阅、不落盘），经 `rollingSummary: true` 开启。 |

### Phase 6 · `v1.1.0`：真正解耦 — Host 级跨预设能力 ✅ 已完成

目标：参考 DSH 0.3 官方 `dsh-agent-team` + `dsh-tool-agent-team` 模式，将顾问升级为 Host 级跨预设能力，在 Standard / PTC / Minimal / 自定义预设中默认关闭、一键开启，且未开启会话零污染；同时平滑兼容历史 `advisor` 会话。详细方案见上文 [v1.1.0 ~ v1.2.0 一节](#v110--v120--真正解耦host-级跨预设能力decouple-1--decouple-9)。

| 顺序 | 条目 | 关键依赖 / 说明 |
|---|---|---|
| 6.1 状态与内核 | `DECOUPLE-1` → `DECOUPLE-2` → `DECOUPLE-3` | 先定义会话/全局启用开关与 `excludedPresets`，再将 `core.js` 升级为 Host 级运行时（钩子零开销守卫 + 防双挂载），最后把全部 3 个工具与 `systemPrompt.section`（含 `retirement`）改为按 Agent 动态隔离。 |
| 6.2 接口与前端 | `DECOUPLE-4` → `DECOUPLE-5` | `ui.js` 拆清 `available` / `enabled` 不再绑定 `advisorPresets` 白名单；`client.js` 在所有支持预设的模型菜单、首页与 `/advisor` 提供一键开关，未开启会话不污染标题栏。 |
| 6.3 装配与验收 | `DECOUPLE-6`（v1.1.0 部分）→ `DECOUPLE-7` → `DECOUPLE-8` | `cordis.patch.yml` 改为顶层 Host 挂载、`preset-advisor` 去重并标为兼容过渡；补齐零污染/跨预设/动态开关测试与 DSH Desktop 实机验证；更新文档与迁移说明。 |

### Phase 7 · `v1.2.0`：彻底移除默认克隆预设 ✅ 已完成

目标：在用户完成过渡后彻底移除默认 `preset-advisor`（24 条 Standard 克隆清单归零），结束对 Standard 插件清单漂移的持续维护。

| 顺序 | 条目 | 关键依赖 / 说明 |
|---|---|---|
| 7.1 清理预设 | `DECOUPLE-6`（v1.2.0 部分）+ `DECOUPLE-7` / `DECOUPLE-8` | 从默认 `cordis.patch.yml` 移除 `preset-advisor`，保留独立可选 `legacy-preset.patch.yml` 供恢复老会话；`check:preset` 转为 Host 契约校验。 |

### 暂缓 / 按需评估池

- **`NEXT-6`（可选的只读取证）**：打破「顾问零工具」原设计，带来额外提示注入面与轮次延迟；待 `v0.9.0` 跑稳后视真实误判/漏报情况再决定是否引入。
- **`NEXT-10`（可选审阅子代理产出）**：主要服务重度多子代理任务，可在 `v1.0.0` 前后按需独立插单。
- **`DECOUPLE-9`（独立拆包）**：在 `DECOUPLE-1 ~ DECOUPLE-8` 完成后，按第三方零 UI 引用或去 `mode` 命名需求决定是否拆为 `@fuyu1993/dsh-advisor-core` + `@fuyu1993/dsh-advisor`。

---

## P3 · 架构重构与工程化

- [x] **P3-2 拆分 `index.js` 并消除与 `ui.js` 的重复逻辑**
  - **位置**：[`index.js`](../index.js)、[`ui.js`](../ui.js)、[`state.js`](../state.js)
  - **方案**：将 2624 行的 `index.js` 按职责拆分为 `shared.js`、`prompts.js`、`transcript.js`、`git.js`、`runner.js`、`tools.js`（v0.8.0 另加 `gates.js`）；抽离 `index.js` 与 `ui.js` 重复的 `rootSessionIdOf`、`withTimeout`/`mapLimit` 与统一 60s 模型目录缓存。拆分后 `index.js` 约 680 行（随后叠加 FEAT 功能后约 1,000 行），详见上文 v0.8.0 一节。

---

## 待排期 · 功能新增规划（FEAT-1 ~ FEAT-8）

- [x] **FEAT-1 Dock 一键「取消本次咨询」与手动「立即审阅」**
  - 新增 loopback + same-origin 取消端点复用 `interruptActiveCalls(rootId)`（并区分「仅取消顾问」与「用户发送了新消息」），在 `AdvisorLiveDock` 提供取消按钮。
  - 在顶部胶囊/弹窗与 `/advisor` 增加手动「立即审阅当前进展」入口，支持在不切换介入模式的前提下随时触发一次审阅。

- [x] **FEAT-2 真正的 `exit_plan_mode` 退出前方案把关与高风险操作前检**
  - 在 `tools/pre-execute` 拦截 `exit_plan_mode`（提供配置开关），让顾问在计划提交给用户审批前完成把关，而不是等到 `agent/turn-stopping`。
  - 可选扩展至高风险操作（如 `git push`、数据库迁移、破坏性命令或大规模跨文件改动）前自动复核。

- [x] **FEAT-3 备用顾问路由（Fallback）自动降级**
  - 支持配置次选 `fallback: { provider, model, reasoningEffort }`，在主顾问超时、限流或连续报错时自动切换，避免长任务整回合退化为无顾问状态。

- [x] **FEAT-4 单次输入上限与任务级 Token 预算护栏**
  - 除 `maxConsultations` 次数限制外，新增可选 `maxInputTokensPerCall`（限制大窗口模型的单次上下文开销）与 `maxTaskTokens`（超阈提示或自动暂停自动巡检）。

- [x] **FEAT-5 按审阅阶段分层的推理强度策略**
  - 在 `proactive` / `hybrid` 模式下允许为日常中途巡检（`periodic`）配置较低 `reasoningEffort`，仅在 `stuck` 连错加速或 `final` 交付复核时使用完整推理强度，平衡时延与质量。

- [x] **FEAT-6 增量 Diff 与可配置的预算 / 忽略规则**
  - 记录上次已审阅的 working-tree / snapshot 标识，连续多轮审阅时优先附带「自上一轮以来的新增变更」并配合完整 `diff --stat`，减少重复 token。
  - 将硬编码的 `24_000` 字符 diff 预算（现 `diffBudgetChars`）与自定义忽略 glob（`ignoreGlobs`，如 `*.pb.go`、`*.generated.ts`）暴露为预设配置项。

- [x] **FEAT-7 审阅历史全文展开与轻量持久化**（v0.9.0）
  - 将设置面板中的近期建议从 5 条 160 字首行摘要升级为可展开全文，附带触发原因（`consult` / `step` / `stuck` / `final` / `compaction`）、结论标签及单次 token/耗时。
  - 轻量审阅统计、用量账本与需求清单持久化到 `~/.dsh/advisor-history.json`（原子写、有界、脱敏、不写回复正文），避免 Host 重启或重开会话后清零。

- [x] **FEAT-8 自定义审阅规则快捷模板与可选仓库级规则文件**
  - 在规则编辑区上方提供常用一键标签（如最小改动、并发安全、向后兼容、安全边界）。
  - 可选支持读取仓库级规则文件（如 `.dsh/advisor-rules.md`），需默认显式开启或严格隔离为非指令数据，防范陌生仓库 prompt injection。

---

## 迭代拓展方向（NEXT-1 ~ NEXT-24）

> 来源：2026-12-14 方向评审。以下条目与上方 `OPT` / `P3` / `FEAT` 不重复；涉及同一区域时在条目内注明关联项，排期见上方「[版本排期路线](#版本排期路线v073--v120)」。
>
> 已完成：`NEXT-19`（外发前脱敏，v0.7.3，见上方 [v0.7.3 一节](#v073--收口修复安全底线与-ci)）；`NEXT-1 ~ NEXT-5`、`NEXT-8`、`NEXT-9`（审阅质量内核，v0.9.0，见上方 [v0.9.0 一节](#v090--审阅质量内核升级)）；`NEXT-7`、`NEXT-11`、`NEXT-12`、`NEXT-14 ~ NEXT-18`（v0.10.0）；`NEXT-13`、`NEXT-20 ~ NEXT-24`（v1.0.0）。

### A · 审阅质量

- [x] **NEXT-1 分级的结构化审阅结论**（v0.9.0，见 [v0.9.0 一节](#v090--审阅质量内核升级)）
  - **位置**：[`index.js`](../index.js#L160-L195)（`ADVISOR_SYSTEM_PROMPT` / `MIDTASK_CHECK_REQUEST` / `FINAL_CHECK_REQUEST`）、[`index.js`](../index.js#L346)（`isNoConcerns`）、[`index.js`](../index.js#L1390)（`executeReview`）
  - **问题**：现在只有 `NO_CONCERNS` 和「有意见」两种结果，运行时无法区分「必须先修」和「顺手一提」，所有意见都以同样的力度注入。
  - **方案**：要求顾问在回答末尾附一个机器可读块（如 `<verdict>{"severity":"blocker|major|minor","checks":[...]}</verdict>`），解析失败时退回现有的纯文本行为。运行时按级别处理：`blocker` 拦住交付并要求主模型先处理，`minor` 只记录不打断。格式说明放在请求末尾，保持系统提示词前缀稳定（不破坏 P1-1）。

- [x] **NEXT-2 跟踪建议是否被采纳**（v0.9.0）
  - **位置**：[`index.js`](../index.js#L697)（`transcriptEntries`）、[`index.js`](../index.js#L2174)（`tools/execute`）、[`state.js`](../state.js#L402)（`setTaskReviews`）
  - **问题**：系统提示词第 4 条只靠顾问自己读文本判断「采纳 / 合理拒绝 / 忽略」，运行时没有任何记录。
  - **方案**：基于 `NEXT-1` 的 `checks[]` 记下建议执行的命令或要读的文件，在 `tools/execute` 中匹配主模型后续有没有真的执行；交付复核时把未执行的 blocker 列进请求末尾重点追问；面板展示采纳率。

- [x] **NEXT-3 锚定需求清单**（v0.9.0）
  - **位置**：[`index.js`](../index.js#L779)（`fitTranscript`）、[`index.js`](../index.js#L1390)（`executeReview`）、[`client.js`](../client.js#L898)（`AdvisorDialogHost`）
  - **问题**：长任务里用户需求散在多条消息中，裁剪或压缩后容易丢；每次审阅都要顾问重新从全量转录稿里归纳需求。
  - **方案**：第一次审阅时让顾问额外输出需求清单（编号 + 原文引用），存入任务状态；之后每次审阅都附带这份清单，交付复核逐条核对；面板里可以查看，用户也能手动修正。用户发出新消息时标记清单「可能过期」，下次审阅时增量更新。

- [x] **NEXT-4 自动附带验证证据**（v0.9.0）
  - **位置**：[`index.js`](../index.js#L697)（`transcriptEntries`）、[`index.js`](../index.js#L1154)（`collectRepositoryEvidence`）
  - **问题**：顾问只能依赖主模型复述「测试已通过」，或者在很长的转录稿里自己去找命令输出。
  - **方案**：从转录稿中识别最近一次测试 / lint / 类型检查命令（如 `npm test`、`pytest`、`tsc`、`cargo test`），抽出命令、退出码和末尾 N 行输出，整理成一张「验证证据卡」放在 diff 旁边；同时注明「这一轮改动之后有没有再跑过验证」。

- [x] **NEXT-5 按改动类型选审阅侧重点**（v0.9.0）
  - **位置**：[`index.js`](../index.js#L1056)（`prioritizeDiff`）、`reviewGuidelines` 注入处
  - **问题**：`reviewGuidelines` 是静态的，不同类型的改动需要的关注点不一样。
  - **方案**：根据 diff 涉及的路径和扩展名自动追加侧重点：前端 UI 要求先看最新截图，`migrations/` 看能否回滚和数据安全，鉴权 / 加密代码看安全边界，`.github/`、`Dockerfile` 看对 CI 和部署的影响。侧重点模板可以和 `FEAT-8` 的快捷模板共用。

- [ ] **NEXT-6 可选的只读取证（默认关闭）**
  - **位置**：[`index.js`](../index.js#L1263)（`runAdvisor`）、[`index.js`](../index.js#L1390)（`executeReview`）
  - **问题**：顾问没有工具，遇到「不读这个文件就判断不了」时只能叫主模型去看，多花一轮。
  - **方案**：允许顾问输出 `NEED_EVIDENCE: read <path>#L1-L80` / `grep <pattern> <path>`，运行时在白名单（只读命令、仅限工作区、复用 `SECRET_FILE_RE` 与符号链接过滤）和预算（每次审阅最多 1~2 轮、总字符上限）内执行，再调用一次顾问。这会突破「顾问没有工具」的原设计，必须默认关闭，并在 README 中明确说明。

### B · 介入时机

- [x] **NEXT-7 自适应巡检间隔**（v0.10.0，见 [v0.10.0 一节](#v0100--体验提速与人机交互)）
  - **位置**：[`index.js`](../index.js#L2242-L2274)（`agent/pre-step`）
  - **问题**：固定每 10 个加权步巡检一次，方向一直正确时浪费钱，出过问题后又太稀疏。
  - **方案**：连续 K 次 `NO_CONCERNS` 后逐步拉长间隔（如 ×1.5，设上限），出现 major / blocker 后收紧到基础值的一半；`reviewEverySteps` 作为基准值，新增可选开关 `adaptiveInterval`。

- [x] **NEXT-8 更多风险信号提前触发**（v0.9.0）
  - **位置**：[`index.js`](../index.js#L2174-L2240)（`tools/execute`）、[`index.js`](../index.js#L123)（`ERROR_STREAK_TRIGGER`）
  - **问题**：目前提前触发只看连续失败，主模型陷入「能跑通但在原地打转」时发现不了。
  - **方案**：新增几种信号：同一个文件在短时间内被反复改（thrash）、同一条命令重复执行、单次删除大量行、动了关键路径（`.github/`、`migrations/`、`auth*`、`*.lock` 以外的依赖清单）。每种信号可单独开关，统一走现有的 `stuck` 提前巡检通道，并在请求末尾说明触发原因。

- [x] **NEXT-9 上下文压缩后检查需求有没有丢**（v0.9.0）
  - **位置**：`agent/*` 压缩事件监听（需确认 DSH 0.3 的压缩 hook 名称）、`NEXT-3` 需求清单
  - **问题**：预设里有压缩插件，长任务压缩后，早期需求和约束容易在摘要里丢掉，主模型自己察觉不到。
  - **方案**：压缩完成后让顾问拿压缩摘要对照需求清单检查一次，发现遗漏时以提醒的形式补回去；计入配额，并受 `maxConsultations` 约束。

- [ ] **NEXT-10 可选审阅子代理产出**
  - **位置**：[`index.js`](../index.js#L352)（`isSubagentAgent`）、子代理结果回传的工具结果
  - **问题**：子代理被完全隔离（FIX-4），它产出的大段改动只在主代理交付复核时才被顺带审阅。
  - **方案**：在子代理结果交回主会话时（`task` 类工具返回），可选触发一次针对该产出的审阅，结论只注入主会话，不改动子代理的门禁；默认关闭。

### C · 成本与速度

- [x] **NEXT-11 中途巡检不阻塞主模型**（v0.10.0，见 [v0.10.0 一节](#v0100--体验提速与人机交互)）
  - **位置**：[`index.js`](../index.js#L2242-L2328)（`agent/pre-step` 中的 `periodic` 审阅）
  - **问题**：中途巡检同步阻塞主模型，思考型顾问常要几十秒到几分钟，长任务总耗时被明显拉长。
  - **方案**：`periodic` 审阅放到后台执行，主模型继续干活；结论返回时，在下一个 `pre-step` 以提醒注入（`NO_CONCERNS` 则直接丢弃）。`stuck` 和 `final` 仍然阻塞。需要处理审阅期间转录稿已前进的情况：在提醒中注明「基于第 N 步的状态」。

- [x] **NEXT-12 一确定无问题就停止生成**（v0.10.0，见 [v0.10.0 一节](#v0100--体验提速与人机交互)）
  - **位置**：[`index.js`](../index.js#L1263)（`runAdvisor` 流式处理）
  - **问题**：中途巡检大多返回 `NO_CONCERNS`，但思考型模型仍会把推理过程完整跑完；顾问偶尔先输出 `NO_CONCERNS` 再接着展开。
  - **方案**：正文开头一旦匹配到完整的 `NO_CONCERNS` 且后面没有更多内容，就立即中止流；为 `periodic` 设置较小的输出上限（如 600 tokens），超出时按「有意见」截断处理。

- [x] **NEXT-13 用滚动摘要代替「中间省略」**（v1.0.0，见 [v1.0.0 一节](#v100--解耦开放与工程化基建)）
  - **位置**：[`index.js`](../index.js#L779)（`fitTranscript`）
  - **问题**：超出顾问上下文窗口时直接删除中间消息，顾问会丢掉中段的关键决策；裁剪点每次移动又会破坏前缀缓存（与 `OPT-8` 相关）。
  - **方案**：维护一份顾问侧滚动摘要，只在裁剪边界推进时增量更新（可以用更便宜的模型生成），用它替换被省略的中段，前缀更稳定，缓存更容易命中。

- [x] **NEXT-14 按价格换算金额并告警**（v0.10.0，见 [v0.10.0 一节](#v0100--体验提速与人机交互)）
  - **位置**：[`state.js`](../state.js#L522-L552)（`recordAdvisorUsage` / `usageLine`）、[`client.js`](../client.js#L898)
  - **问题**：用量台账只有 token 数字，用户难以直观感受花了多少钱。
  - **方案**：允许在预设中配置各模型的单价（输入 / 输出 / 缓存命中），面板和 `advisor_models` 显示估算金额；与 `FEAT-4` 的 token 预算一起支持金额阈值告警。

### D · 交互

- [x] **NEXT-15 对建议表态：采纳 / 忽略 / 追问**（v0.10.0，见 [v0.10.0 一节](#v0100--体验提速与人机交互)）
  - **位置**：[`client.js`](../client.js#L1582)（`AdvisorToolView`）、[`client.js`](../client.js#L1485)（`AdvisorLiveDock`）
  - **问题**：顾问建议出现后，是否听从完全由主模型自行决定，用户没有简单的方式表态。
  - **方案**：在建议卡片上加「采纳 / 忽略 / 追问」三个按钮，用户的选择作为**用户发出的**消息写入对话（例如「请按顾问第 2 点处理」），变成真正的需求；「追问」打开 `NEXT-16` 的侧边对话。

- [x] **NEXT-16 用户直接问顾问（侧边对话）**（v0.10.0，见 [v0.10.0 一节](#v0100--体验提速与人机交互)）
  - **位置**：[`ui.js`](../ui.js#L382)（新增 API）、[`client.js`](../client.js#L898)
  - **问题**：用户想听听第二意见（比如「这个方案靠谱吗」）时，只能经过主模型转述。
  - **方案**：在面板里提供侧边对话，用户就当前会话直接向顾问提问；带上当前转录稿，但问答不写进主对话，也不影响门禁状态；计入用量台账。

- [x] **NEXT-17 窗口在后台时发系统通知**（v0.10.0，见 [v0.10.0 一节](#v0100--体验提速与人机交互)）
  - **位置**：[`client.js`](../client.js#L1485)（`AdvisorLiveDock`）
  - **问题**：长任务时用户往往切走窗口，交付复核发现 blocker 或顾问不可用时察觉不到。
  - **方案**：在 `document.hidden` 时，对 blocker 结论、顾问连续不可用（熔断）、超时等事件调用 Notification API（首次使用时申请权限，面板里可以关闭）。

- [x] **NEXT-18 导出审阅报告**（v0.10.0，见 [v0.10.0 一节](#v0100--体验提速与人机交互)）
  - **位置**：`advisor_models` 输出、[`client.js`](../client.js#L898)
  - **问题**：审阅过程只留在会话里，难以复用到 PR 或代码评审。
  - **方案**：一键把本任务的需求清单、各次审阅（触发原因 / 结论级别 / 摘要）、采纳情况和最终 `diff --stat` 导出成 Markdown，可以直接当 PR 描述的附录。

### E · 安全与隐私

- [x] **NEXT-20 按供应商分级信任**（v1.0.0，见 [v1.0.0 一节](#v100--解耦开放与工程化基建)）
  - **位置**：[`state.js`](../state.js#L193)（`resolveEffectiveConfig`）、[`index.js`](../index.js#L1154)（`collectRepositoryEvidence`）
  - **问题**：不同供应商的数据政策不同，目前所有顾问拿到的内容完全一样。
  - **方案**：预设新增 `untrustedProviders`（或按路由单独标记），对这些供应商不附 diff 和未跟踪文件摘录、不转发图片，只发送脱敏后的对话；面板中用标识提示当前顾问属于受限模式。

### F · 架构、生态与工程化

- [x] **NEXT-21 顾问能力不再绑定 advisor 预设**（v1.0.0，见 [v1.0.0 一节](#v100--解耦开放与工程化基建)）
  - **位置**：[`index.js`](../index.js#L378-L391)（`apply` / `applyAdvisorPreset`）、[`cordis.patch.yml`](../cordis.patch.yml)
  - **问题**：顾问能力只能通过复制 Standard 全部 24 条插件的 `advisor` 预设使用；PTC、极简等预设用不了，而且每次 DSH 调整 Standard 都要同步（参见 `ADAPT-1`）。
  - **方案**：把核心逻辑拆成可单独挂载的插件（如 `@fuyu1993/dsh-advisor-core`），让用户可以在任意预设上一键开启顾问；`advisor` 预设保留，作为「Standard + 顾问」的便捷组合。可以和 `P3-2` 的模块拆分一起做。

- [x] **NEXT-22 对外发出审阅事件**（v1.0.0，见 [v1.0.0 一节](#v100--解耦开放与工程化基建)）
  - **位置**：[`state.js`](../state.js#L362)（`publishSessionEvent`）、[`index.js`](../index.js#L1390)
  - **问题**：审阅结论只供本插件内部使用，workflow 等其他插件无法据此编排。
  - **方案**：通过 `ctx.emit` 发出 `advisor/reviewed` 一类事件，载荷为 `{ sessionId, kind, severity, checks, usage }`（不含对话正文），并在 README 中写明契约。

- [x] **NEXT-23 离线评测：回放会话对比模型与提示词**（v1.0.0，见 [v1.0.0 一节](#v100--解耦开放与工程化基建)）
  - **位置**：新增 `scripts/eval/`、`test/fixtures/`
  - **问题**：修改提示词、换顾问模型都缺乏量化依据，只能凭感觉。
  - **方案**：录制若干真实会话，在用户同意的前提下脱敏后存成样本，人工标注「应该报的问题」；回放时调用不同顾问模型或提示词版本，统计检出率、误放行率（该报问题却回了 `NO_CONCERNS`）、误报率、token 和耗时，作为提示词改动的回归基线。

- [x] **NEXT-24 类型检查与 DSH 兼容性矩阵**（v1.0.0，见 [v1.0.0 一节](#v100--解耦开放与工程化基建)）
  - **位置**：`.github/workflows/`、`package.json`
  - **问题**：5,000+ 行的 JS 没有类型检查；DSH 仍处在 rc 阶段，宿主接口变化（比如 `ADAPT-2` 删掉了 `when`）只能等到出问题才发现。
  - **方案**：用 JSDoc 加 `tsc --checkJs --noEmit` 做类型检查；在 `P3-3` 的 CI 中增加定时任务，对 npm 上 DSH 的 `latest` / `next` 标签跑 `npm test` 和 `check:preset`，失败时自动开 issue。
