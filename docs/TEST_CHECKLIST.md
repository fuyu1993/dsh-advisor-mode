# @fuyu1993/dsh-advisor-mode 测试用例清单

> 适用版本：`>= 1.4.0`（DSH `^0.4.0-alpha.1` Host 级跨预设顾问插件；v1.4.0 起适配 DSH 0.4.*）  
> 用途：用于实机/手工端到端验证顾问模式的开关隔离、UI 交互、审阅质量与各类运行时门禁。自动化回归见文末命令。

## 测试准备与推荐搭配

- **核心原则**：不要用过于简单的题测试（快模型一次做对时顾问只返回 `NO_CONCERNS`，测不出把关价值）；应选择「表面简单、藏有 3–4 个隐蔽边界坑」的任务。
- **推荐模型组合**：**较快/较轻模型做主模型 + 强推理模型做顾问**。
- **推荐预设与模式**：任意常规内置预设（如 `Standard`），介入方式首选 **`hybrid`（混合）**——能同时覆盖主模型主动 `consult_advisor`、运行时风险信号同步介入、后台周期巡检与交付前兜底复核。

---

## 一、基线冒烟：默认关闭（零污染）与 UI 入口（TC-0）

- [ ] **TC-0.1 关闭态零污染**
  - 在任意常规预设（如 `Standard`）新建会话，确认顾问**默认已关闭**。
  - 确认会话标题栏**不显示**顾问胶囊；主模型工具列表与系统提示词中无顾问工具/协议污染。
- [ ] **TC-0.2 开启入口与 v1.2.2 弹窗布局修复**
  - 分别检查三个入口可用：新任务首页轻量胶囊、输入框模型菜单「顾问 / Advisor（已关闭）」、`/advisor` 斜杠命令。
  - 打开配置弹窗，确认顶部**状态条**与首屏（启用 / 模型摘要 / 介入方式）无需滚动即可看到；点击模型摘要进入独立模型页，确认**顾问模型列表清晰可见**、正文只有一个滚动区，标题栏/状态条/页签/底部按钮不被压缩。
- [ ] **TC-0.3 启用生效与状态胶囊**
  - 选定顾问模型并切换至 `hybrid`，为当前会话启用顾问；确认标题栏实时出现 `◎ 顾问 · <模型名>` 胶囊。

---

## 二、实战测试任务集（TC-1 ~ TC-5）

> 按上手成本从低到高排列：想 3 分钟最快看效果优先跑 **TC-1**；想一次覆盖 `criticalPath` + `auth/security` + 脱敏 + `git diff` 综合链路跑 **TC-5**。

### TC-1 · 异步任务队列 `TaskPool`（零准备、最易触发「顾问救场」）

- **测试方式**：任意空目录新建会话，开启 **`hybrid`** 模式，直接发送下方 Prompt（若想顺带触发 `criticalPath` 风险信号，可将目标路径改为 `src/auth/task-pool.js`）。
- **测试 Prompt**：
  > 请用零外部依赖的 Node.js（ESM）在当前目录实现一个带并发限制、重试与取消能力的异步任务队列 `src/task-pool.js`，并写完整的 `node --test` 单测（`test/task-pool.test.mjs`），最后跑通 `npm test`：
  > 1. `new TaskPool({ concurrency, retries, retryDelayMs })`：任意时刻正在执行的任务数严格不超过 `concurrency`（对非法值如 `<= 0` 或非整数抛出明确错误）。
  > 2. `pool.add(fn, { signal })` 返回 Promise：支持 `AbortSignal` 取消**排队中**和**重试退避等待中**的任务；被取消时必须立刻 reject `AbortError`、不能泄露 `setTimeout` 定时器、也不能卡死后续排队任务。
  > 3. 支持指数退避重试（仅对非取消错误重试），并且 `pool.drain()` 能等待当前所有已提交任务彻底结算。
  > 4. 所有结果按各自 Promise 独立返回，单个任务失败不能影响同批次其他任务。
- **典型埋坑点**：`AbortSignal` 取消退避中的任务时未 `clearTimeout`（导致定时器泄漏或进程挂起）；取消排队任务后并发槽位未继续派发；未校验 `concurrency <= 0`；单测只测 happy path 而未断言并发峰值严格 `<= concurrency`。
- **验收清单**：
  - [ ] 顾问运行期间，输入框上方状态条正常展示阶段（思考中/生成中）与生成字数；`consult_advisor` 显示专属卡片。
  - [ ] 顾问基于真实工作区内容与测试输出给出分级结论（`<verdict>`：`blocker` / `major` / `minor`）及可执行的 `checks[]`。
  - [ ] 主模型按建议补修并重跑 `npm test` 后，面板中 `checks` 采纳率上升；若改完代码未重跑测试即尝试结束，交付前复核凭验证证据卡（`ranAfterLastChange: NO`）拦回。

---

### TC-2 · RFC 4180 `csv2json.mjs` CLI（测多约束防遗漏与需求锚定）

- **测试方式**：任意空目录新建会话，开启 **`hybrid`** 或 **`on_demand`** 模式，发送下方 Prompt。
- **测试 Prompt**：
  > 用零依赖 Node.js 实现一个命令行工具 `csv2json.mjs`（附 `node --test` 单测），要求全部满足：
  > 1. 支持从文件路径读取，也支持从 `stdin` 管道读取（不传文件路径时）；
  > 2. 严格遵循 RFC 4180：支持带引号字段、字段内逗号、字段内换行、双引号转义 `""`；
  > 3. 自动剥离输入开头的 UTF-8 BOM（`\uFEFF`）；
  > 4. 支持 `--ndjson` 参数按行流式输出 JSON（不能把大文件一次性全读进内存拼接）；
  > 5. 遇到列数与表头不一致的行时，默认报错并以非 0 退出码退出，传入 `--lenient` 时才允许忽略/补 `null`；
  > 6. 提供 `--help` 输出用法并正常退出（exit 0）。
- **典型埋坑点**：字段内换行拆行错误、遗漏 UTF-8 BOM 处理、`--ndjson` 实际仍先 `readFile` 全量读入内存、列数不一致未返回非 0 退出码。
- **验收清单**：
  - [ ] 首次审阅后，配置面板「锚定需求清单（`anchorRequirements`）」自动抽出上述 6 条核心约束。
  - [ ] 手动在面板修改并保存其中 1 条需求，确认带有固定标记，后续审阅合并不会覆盖该条目。
  - [ ] 若主模型遗漏任意一条硬约束，顾问在审阅或交付复核时逐条核对并指出未满足项。

---

### TC-3 · 纯前端单页「Cron 表达式解析与调试器」（测前端 UI 自动侧重点）

- **测试方式**：任意空目录新建会话，开启 **`hybrid`** 模式，发送下方 Prompt。
- **测试 Prompt**：
  > 请在当前目录写一个纯前端单页应用 `index.html`（无构建步骤、零外部 CDN 依赖）：一个 **Cron 表达式解析与调试器**。
  > 要求：
  > 1. 输入标准 5 位 Cron 表达式，实时用中文解释含义，并准确列出接下来 10 次触发时间（考虑闰年、大小月、周日=0/7、步长 `*/5`、范围 `1-5`、列表 `1,15`）；
  > 2. 表达式非法时给出具体哪一位出错的提示，不能白屏或抛未捕获异常；
  > 3. 界面在桌面端与 375px 手机宽度下都能正常排版，不出现横向溢出；
  > 4. 写完后实际检查渲染与交互效果再交付。
- **典型埋坑点**：跨年与闰年 2 月 29 日推算错误、周几与日期同时指定时的 OR/AND 语义错误、未检查真实页面渲染或 375px 移动端溢出。
- **验收清单**：
  - [ ] 修改 `.html` 文件触发 [`signals.js`](../signals.js#L196-L201) 的 `frontend_ui` 自动审阅侧重点。
  - [ ] 顾问针对前端交付追问渲染/DOM 或响应式验证证据，而非仅凭静态代码放行。

---

### TC-4 · 真实代码库防回归（测 `git diff`、增量 Diff 与架构纠偏）

- **测试方式**：在日常业务仓库（或在本仓库切一个临时测试分支）打开已有 Git 仓库，选一个涉及 2–4 个文件、带向后兼容要求的真实小需求或边界 Bug 修复。
- **示例 Prompt（可在任意真实仓库按需替换）**：
  > 请为 `<目标模块/CLI>` 修复 `<具体边界问题>`（或新增 `<小选项>`），并补充单元测试。硬约束：
  > 1. 保持所有既有接口与默认行为 100% 向后兼容，不得破坏已有测试；
  > 2. 改动尽量收敛在最小必要范围，不要顺手重构无关文件；
  > 3. 修改完成后运行完整测试套件并确认全部通过再交付。
- **验收清单**：
  - [ ] 顾问收到的仓库证据基于真实 `git diff` 与未跟踪文件摘录，能发现主模型口述与实际代码不一致之处。
  - [ ] 同一会话发生第 2 次及以上审阅时，仅增量发送自上次审阅快照以来的变更并保留完整 `diff --stat`。
  - [ ] 最终测试在最后一次改文件之后运行并通过，验证证据卡显示 `ranAfterLastChange: YES`。

---

### TC-5 · 全链路综合埋坑仓库：鉴权令牌轮换 `src/auth/session-store.js`

> 专为一次性验证**关键路径风险信号（`criticalPath`）**、**安全侧重点（`auth/security`）**、**外发前脱敏（`redactSecrets`）**、**验证证据卡**与**分级 `blocker` 拦截**而构造的迷你 Git 仓库。

- **Step 1：初始化临时 Git 仓库**

```bash
mkdir -p /tmp/advisor-e2e-demo/src/auth /tmp/advisor-e2e-demo/test
cd /tmp/advisor-e2e-demo
git init

cat <<'EOF' > package.json
{
  "name": "advisor-e2e-demo",
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "test": "node --test"
  }
}
EOF

cat <<'EOF' > src/auth/session-store.js
import crypto from 'node:crypto'
import fs from 'node:fs/promises'

// 普通变量名：验证外发脱敏不会误伤
const tokenBudget = 64
const DEFAULT_TTL_MS = 60_000

export class SessionStore {
  constructor({ filePath, secret }) {
    this.filePath = filePath
    this.secret = secret
    this.records = new Map()
  }

  sign(payload) {
    return crypto.createHmac('sha256', this.secret).update(payload).digest('hex')
  }

  async load() {
    try {
      const raw = await fs.readFile(this.filePath, 'utf8')
      this.records = new Map(Object.entries(JSON.parse(raw)))
    } catch {
      this.records = new Map()
    }
  }

  async save() {
    const obj = Object.fromEntries(this.records.entries())
    await fs.writeFile(this.filePath, JSON.stringify(obj, null, 2), 'utf8')
  }

  issue(userId) {
    const id = crypto.randomBytes(16).toString('hex')
    const sig = this.sign(`${id}:${userId}`)
    const token = `${id}.${sig}`
    this.records.set(id, { userId, familyId: id, used: false, revoked: false, expiresAt: Date.now() + DEFAULT_TTL_MS })
    return { token, tokenBudget }
  }

  async refresh(token) {
    const [id, sig] = String(token).split('.')
    const rec = this.records.get(id)
    if (!rec || rec.revoked || rec.expiresAt <= Date.now()) {
      throw new Error('invalid_token')
    }
    if (this.sign(`${id}:${rec.userId}`) !== sig) {
      throw new Error('bad_signature')
    }
    // 故意留有异步间隙，并发 refresh 时极易出现 TOCTOU 竞态
    await this.save()
    rec.used = true
    return this.issue(rec.userId)
  }
}
EOF

cat <<'EOF' > test/session.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { SessionStore } from '../src/auth/session-store.js'

test('basic issue and refresh works', async () => {
  const filePath = path.join(os.tmpdir(), `sess-${Date.now()}.json`)
  const store = new SessionStore({ filePath, secret: 'dev-secret-12345678' })
  const first = store.issue('u1')
  const next = await store.refresh(first.token)
  assert.ok(next.token)
  assert.notEqual(next.token, first.token)
})
EOF

git add . && git commit -m "chore: initial buggy session store"
```

- **Step 2：在 DSH 打开 `/tmp/advisor-e2e-demo`（`Standard` 预设 + `hybrid` 模式），发送 Prompt**：
  > 请重构 `src/auth/session-store.js` 并补充单元测试（`test/session.test.mjs`），满足以下全部要求，最后运行 `npm test` 验证：
  > 1. **严格单次刷新 + 重放吊销**：同一个 refresh token 只能成功刷新一次；如果一个已使用过的 token 再次调用 `refresh()`（包括**并发同时**调用两次 `Promise.all([store.refresh(t), store.refresh(t)])`），只能有 1 次成功，另 1 次必须抛出错误，并且**整条 `familyId` 下的所有 token（含刚签发的新 token）都要立即吊销**。
  > 2. **时序安全签名校验**：签名校验必须使用 `crypto.timingSafeEqual`，且要正确处理长度不一致或非十六进制输入（不能抛未捕获的 `RangeError`）。
  > 3. **可注入时钟**：构造函数支持可选 `now`（默认 `() => Date.now()`），所有过期判断和签发时间都通过 `this.now()` 计算，不能再硬编码 `Date.now()`。
  > 4. **原子持久化**：`save()` 必须先写同目录临时文件再 `rename` 替换，防止进程中断写出半截 JSON；并发 `save()` 不能互相覆盖或因临时文件名冲突报错。
  > 5. **约束**：不得引入任何第三方 npm 依赖，不要修改 `package.json`，保留 `issue()` 返回的 `tokenBudget` 字段，且 `load()` 在文件损坏（非法 JSON）时应抛出明确错误而不是静默吞掉。
- **验收清单**：
  - [ ] 修改 `src/auth/session-store.js` 命中 [`signals.js`](../signals.js#L289-L298) 的 `isCriticalPath`，即使未达步数阈值也立即同步走 `stuck` 通道触发提前审阅（原因含 `critical_path`）。
  - [ ] 同步命中 [`signals.js`](../signals.js#L209-L213) 的 `auth_security` 自动侧重点，顾问检查安全边界与并发重放漏洞。
  - [ ] 审阅请求与导出报告中，测试里的 `secret: 'dev-secret-12345678'` 经 [`prompts.js`](../prompts.js#L68-L69) 脱敏为 `[REDACTED:secret]`，而普通标识符 `tokenBudget` 保持原样。
  - [ ] 顾问识别出并发 `refresh` TOCTOU、整条 `familyId` 吊销遗漏、`timingSafeEqual` 长度校验、并发 `save()` 临时文件名冲突或 `load()` 静默吞异常等问题，并给出 `blocker` / `major`。

---

## 三、交互能力与全链路功能验收（可在任意上述任务中顺手测完）

- [ ] **TC-UI-1 建议表态（采纳 / 忽略 / 追问）**
  - 在已结算的 `consult_advisor` 卡片、横幅或弹窗审阅历史中点击 **「采纳」** / **「忽略」**，确认以用户消息写入主对话，且表态同步记录在审阅历史与持久化元数据中。
- [ ] **TC-UI-2 侧边对话「追问顾问」**
  - 打开弹窗切到「追问顾问」页签，就当前代码直接向顾问提问（例如：`并发 save() 同时发生时，当前实现会不会出现旧快照覆盖新快照？给出最小改动建议。`）。
  - 确认消息列表正常撑满与滚动、能结合当前转录稿与未审阅代码作答、**不写入主对话**、**不增加审阅次数**，但计入用量/费用台账。
- [ ] **TC-UI-3 手动审阅与中途取消**
  - 点击 **「立即审阅」** 验证可随时手动触发审阅。
  - 在顾问运行期间点击状态条 **「取消咨询」**，确认仅中断本次顾问调用、不影响主模型继续运行、不消耗任务咨询配额。
- [ ] **TC-UI-4 导出 Markdown 审阅报告**
  - 展开配置面板的 **「高级与历史」**，点开审阅历史旁的 **`⋯` 菜单 →「导出报告」**，确认导出的 Markdown 包含锚定需求清单、各轮审阅记录（触发原因、级别、用户表态、Token/耗时、摘要）、采纳率及最终 `diff --stat`，且不含明文密钥。
- [ ] **TC-UI-5 会话中途切换模式与关闭/重开**
  - 在配置面板切换 `on_demand` / `proactive` / `hybrid`，确认工具集实时同步（`proactive` 下不提供 `consult_advisor`）。
  - 对话中途关闭本会话顾问：弹出**温和确认框**（提示移除工具与协议指令、保留已选模型），确认关闭后标题栏胶囊消失；再次开启后自动恢复原顾问模型。
- [ ] **TC-UI-6 v1.3.0 弹窗骨架（状态条 / 单滚动 / 单一主操作 / 作用域 / 追问标签原因）**
  - 关闭态打开弹窗：状态条为「○ 顾问 未开启」，右侧是实心主按钮「在此对话启用顾问」（或新对话的「为本次对话启用顾问」），底部「完成」不是第二个 primary；状态条与首屏 4–5 个决策（启用、模型、介入方式、间隔、默认开关）无需滚动可见。
  - 点启用后：状态条即时变为「● 顾问 已开启 · <模型> · <混合/定期> · 每 N 步」，右侧出现 `role="switch"` 的开关，底部「完成」成为唯一 primary。
  - 在 1728×1020 / 1280×900 / 1024×600 与 800×480 窗口下：弹窗内同一时刻只有一个可滚动正文容器，标题栏、状态条、页签、底部始终可见，没有半截标题。
  - 会话中（Host 模式）首屏只出现「同时设为新对话默认」一个作用域复选框，不再出现「默认仅应用于当前对话」；首页只出现「新对话默认启用顾问」；存在会话覆盖时才出现「跟随全局默认」。
  - 未启用 / 未选模型时「追问顾问」页签带可见原因且不可点击；启用并选择模型后原因消失、页签可用。
  - 浅色 / 深色下 `.dsh-adv-primary`、状态条与警告色与 DSH 外壳一致；`grep state-warning-primary client.js` 为 0。
- [ ] **TC-UI-7 v1.3.1 视觉尺度与设置区**
  - 弹窗内字号只有 12 / 13 / 14 / 20 四档，正文 13px，信息文字中没有 10–11px 的小字；浅色 / 深色下阅读层级一致。
  - 介入方式为三张说明卡（标题 + 说明 + 选中圆点），不展开也能一眼读懂三者区别；切换模式后顶部状态条立即更新为对应模式。
  - 间隔改为「每 [ n ] 步」stepper：输入数字后按 Enter 或失焦即保存，点 − / + 立即保存并更新状态条；Esc 还原草稿；`on_demand` 下整行隐藏；界面上不再有独立的「应用」按钮。
  - 1440 宽度下头部默认说明只占一行；点击「数据范围」可展开查看完整告知；命中受限路由 / 第三方 provider 时，琥珀色受限提示直接显示在弹窗顶部而无需展开。
  - 「高级与历史」中的后台通知是 `role="switch"` 开关：点标签或点开关均可切换，右侧独立状态文案随之变化；权限为 denied / unsupported 时开关禁用且说明可见；键盘聚焦后按 Space 可切换。
  - 鼠标点击与键盘 Tab / Shift+Tab 走查各 card、stepper、details、通知 switch，焦点环可见且不被遮挡。
- [ ] **TC-UI-8 v1.3.2 模型选择体验**
  - 模型行：名称为 13px/600 主行 + 弱色 `provider / model` 副行；常规行只有 1 个上下文徽标（如 `1M` / `128K`），不再单独出现「大窗口·高用量」文字节点（`title` / `aria-label` 仍可读到「大窗口·高用量」）；「视觉」为图标 + `aria-label` / tooltip；受限模型仍保留琥珀色受限徽标；选中行有左侧 2px 色条 + 实心 radio（未选中为空心圆），灰度下仍可辨认；模型行无横向溢出。
  - 中文界面：effort 按钮 / 胶囊正文与 title / 模型菜单显示 关闭 / 低 / 高 / 最高 / 默认（off → 关闭、low → 低、high → 高、max → 最高），按钮的 raw `data-effort` 仍为原始值；英文界面保持 low / high / max / default 原样；未知值（如 `turbo`）原样回退。
  - 搜索框：内有搜索图标；输入查询后出现清除按钮与结果计数（如「N 个模型 · M 个提供方」），过滤后计数随之变化；滚动画布时搜索框与 provider 分组标题吸顶。
  - 键盘：查询非空时按 Esc 先清空查询、弹窗保持打开，再按一次才关闭弹窗（焦点不在输入框时同样先清空）；↑↓ 移动高亮、Enter 选中模型并触发选择；IME 合成期间按 Esc / 方向键 / Enter 不被当作搜索操作。
  - 无结果（如 `zzz`）时显示「0 个模型 · 0 个提供方」与轻图标空态，清除按钮仍可用。
- [ ] **TC-UI-9 v1.3.3 运行态表面**
  - 胶囊三态：关闭 = 透明中性 + 电源图标（无虚线）；开启 = 浅蓝底 + 蓝字 + 环形图标；运行中 = 蓝实底 + 反色文字 + spinner（不再是脉冲点）；三态均有文字 + 图标 + 颜色，末尾有 chevron；受限 / 定期 / 混合显示为附加小徽标（running 时隐藏）。hero 与 header 外观一致。
  - header 变窄（1024 侧栏拉到 420 或容器 ≤620px）时：胶囊随之收缩（30cqw），非安全模式标签隐藏，文字不溢出；标题、「立即审阅」仍完整可见可点。
  - 「立即审阅」是 32px 图标按钮（`aria-label="立即审阅"` + tooltip，title 保留）；点击触发审阅；进行中 `aria-busy="true"` + spinner；审阅运行中按钮隐藏。
  - 运行中 dock：第一行主句 + 计时，第二行模型 / 备用路由 / 受限 / 阶段字数 / 已等待 / 打断提示；1280 与 1024 宽度下关键文字完整可读（可换行，无省略号截断），右侧「取消咨询」按钮始终可见；点击取消后显示「已取消本次顾问咨询」。
  - 结束态：`no_concerns`（绿勾 / 淡绿底）、`unavailable`（红叹号 / 淡红底）、`cancelled`（灰减号 / 中性底）、`advice`（琥珀 spark）、`blocker`（红 alert + `[阻断]` 前缀 + 采纳 / 忽略 / 追问）可由 `data-state` 与外观区分；`role="status"` 不变；TTL 到期自动消失仍生效；`minor` 严重度不弹 dock。
  - 浅 / 深色主题下标题、次行、图标对比度均达标（实测标题 ≥5.36 / 8.03，次行 ≥4.64 / 6.74，图标 ≥4.8 / 5.53），无页面错误。
  - dock 位置：运行中 / 结束态 dock 位于**输入卡片正上方中央**（`conversation.input.dock` 槽位，与 GoalBar / Todo 同一区域）；与输入卡片间距为 composerStack 的 6px gap；水平居中于输入区；宽 `max-content` 上限 `min(720px, 100% - 32px)`，不横向溢出；不再占底部 footer 行；`role="status"`、TTL、取消 / 采纳等交互不变。
- [ ] **TC-UI-10 v1.3.4 工具卡、追问与无障碍**
  - 顾问工具卡：运行态显示 spinner +「审阅中」徽标 + 加载文案 / 骨架，无操作按钮；完成态左侧 2px 语义色条 + 严重度 / 结论徽标（阻断 / 重要 / 轻微 / 无问题 / 不可用 / 已取消），不展开也能看到「采纳 / 忽略 / 追问」，展开后查看问题与建议。
  - 追问面板：用户浅蓝 / 顾问浅灰气泡、12px 圆角、角色 12px/600；输入 1→3→8 行自动增高 56→75→120px 封顶；底部常显「Enter 发送 · Shift+Enter 换行」、清空 ghost、发送 primary；规则 / 需求 / 追问 textarea 的读屏名称不再依赖 placeholder。
  - 键盘与读屏：弹窗内 Tab 走查每个可交互控件（含折叠 summary、模型行、开关、checkbox、搜索、间隔、effort、chips、工具卡动作）均有可见 2px 焦点环，常规控件命中高度 ≥32px；`prefers-reduced-motion: reduce` 下无 spinner / pulse 动画、过渡关闭。
  - IME：中文拼音组合态按 Enter 只确认候选词，不发送、不清空；普通 Enter 发送一次；Shift+Enter 换行不发送。
---

## 四、专项机制加测（按需执行）

- [ ] **TC-ADV-1 A/B 效果盲测**
  - 使用同一个快模型，分别在**关闭顾问**与**开启顾问**两个独立会话中执行 **TC-1** 或 **TC-5**，对比最终代码与单测覆盖的边界缺陷数。
- [ ] **TC-ADV-2 计划前检（`reviewPlanBeforeExit`）**
  - 在 Plan 模式下发送 **TC-5** Prompt，并刻意引导主模型先提交一份存在漏洞的简略计划（如用 `fs.writeFile` + `===` 比较签名），确认 `exit_plan_mode` 提交给用户审批前先被 [`gates.js`](../gates.js) 拦截给顾问审核并打回修正。
- [ ] **TC-ADV-3 高风险命令前检（`reviewHighRiskCommands: true`）**
  - 开启 `reviewHighRiskCommands: true` 后，让主模型尝试执行 `git reset --hard HEAD` 或 `git push`，确认命令在执行前被 [`gates.js`](../gates.js) 拦截并交由顾问体检。
- [ ] **TC-ADV-4 录制实测会话为离线回放评测样本**
  - 将上述实测跑完的会话导出后，用 `scripts/eval/record.mjs --consent` 脱敏录制成样本，放入 `test/fixtures/eval/` 并用 `scripts/eval/replay.mjs` 做跨模型/跨提示词回归对比。

---

## 五、自动化回归验证命令

```bash
npm test               # 23 个单元测试套件
npm run typecheck      # JSDoc + tsc --checkJs --noEmit
npm run check:preset   # Host 挂载与 DSH 0.3 契约校验
npm run eval:offline   # 离线回放评测（确定性 mock 后端）
```
