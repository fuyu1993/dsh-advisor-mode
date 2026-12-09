# @fuyu1993/dsh-advisor-mode 优化清单

> 基线版本：`v0.5.0`（`161b1de`）  
> 整理日期：2026-12-08  
> 进度：**v0.5.1 已完成 P0-1 ~ P0-5；v0.6.0 已完成 P1-1 ~ P1-4；v0.7.0 已完成 P2-1 ~ P2-4**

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

## P3 · 架构重构与工程化

- [ ] **P3-1 清理死代码与主题/文案细节**
  - **位置**：[`index.js`](../index.js#L167)、[`index.js`](../index.js#L353)、[`client.js`](../client.js#L207)
  - **方案**：
    - 在 `collectRepositoryEvidence` 中实际使用 `state.dirtyCwd`（兼容子代理在独立 worktree 修改文件），或移除该未读字段。
    - `MODE_PROTOCOL` 第 167 行补齐 `"hybrid"` 说明。
    - `.dsh-adv-badge[data-warn=true]` 改用 `--dsw-alias-state-warning-primary` 主题 token。

- [ ] **P3-2 拆分 `index.js` 并消除与 `ui.js` 的重复逻辑**
  - **位置**：[`index.js`](../index.js)、[`ui.js`](../ui.js)、[`state.js`](../state.js)
  - **方案**：将 1844 行的 `index.js` 按职责拆分为 `transcript.js`、`git.js`、`prompts.js`、`runner.js`、`tools.js`；抽离 `index.js` 与 `ui.js` 重复的 `rootSessionIdOf`、`withTimeout`/`mapLimit` 与统一 60s 模型目录缓存。

- [ ] **P3-3 补齐 CI 工作流与 `cordis.patch.yml` 漂移检查**
  - **位置**：`.github/workflows/`、[`cordis.patch.yml`](../cordis.patch.yml)
  - **方案**：新增 push / PR 自动执行 `npm test` 的 GitHub Actions 工作流；补充核对脚本或发版检查项，防止 `cordis.patch.yml` 复制的 Standard 23 条插件清单随上游 DSH 升级而漂移。
