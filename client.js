/*
 * Advisor mode — browser half.
 *
 * Provides cohesive advisor-model & intervention-mode configuration BOTH before
 * a conversation starts (home / blank session) and during an active session:
 *
 *   1. `conversation.hero.options` — compact pill beside the mode selector on
 *      the home screen (before conversation).
 *   2. `conversation.input.model.options` — native-styled "Advisor" row inside
 *      the composer's bottom-right model selector (both before & during).
 *   3. `conversation.session.header.actions` — compact status/selector pill in
 *      the conversation header (during conversation).
 *   4. `/advisor` slash command via `commandUi` (both before & during).
 *   5. `conversation.input.dock` — live status card in the composer stack
 *      directly above the input bar when an advisor call is running (or just
 *      completed silently).
 */
window.__ModuleLoader__.load({
  id: '@fuyu1993/dsh-advisor-mode',
  factory(require) {
    // The browser bundle is injected by DSH at runtime; the JSDoc `tsc --checkJs`
    // pass (NEXT-24) does not ship React typings, so these two handles are any.
    /** @type {any} */
    const React = require('react')
    /** @type {any} */
    const ReactDOM = require('react-dom')
    const h = React.createElement
    const { useEffect, useMemo, useRef, useState } = React

    const browserZh = typeof navigator !== 'undefined' && /^zh/i.test(navigator.language ?? '')
    // DSH's locale service replaces the browser-derived default once the plugin
    // mounts, so the dictionaries stay side by side and `copy` is rebound.
    const copies = {
      zh: {
          pick: '选择顾问模型',
          seat: '顾问',
          noneShort: '无',
          noneRow: '无（暂不使用顾问）',
          noneDesc: '不自动或主动调用顾问，仅保留当前预设原有能力',
          title: '顾问设置',
          detail: '主模型在关键节点把完整对话（含工具结果和图片）交给所选顾问模型审阅；若选择自定义 Provider 或第三方模型，内容将发送给对应服务商。顾问只返回建议，不能读写文件或执行命令。',
          detailShort: '顾问会审阅完整对话（含工具结果与图片），只给建议，不能改写文件或执行命令。',
          dataScope: '数据范围',
          scopeSessionOnly: '更改仅应用于此对话。',
          alsoDefault: '同时设为新对话默认',
          modelLabel: '顾问模型',
          changeModel: '更换',
          advancedLabel: '高级与历史',
          backToSettings: '返回设置',
          moreActions: '更多操作',
          done: '完成',
          chatUnavailableBlank: '开始对话后可用于追问。',
          chatUnavailableEnable: '启用顾问后可用于追问。',
          chatUnavailableModel: '选择顾问模型后可用于追问。',
          chatUnavailableBoth: '启用顾问并选择模型后可用于追问。',
          interventionLabel: '介入方式',
          onDemand: '按需咨询',
          onDemandHint: '主模型在动手前、卡住时、换方案前、交付前主动咨询',
          proactive: '定期审阅',
          proactiveHint: '隐藏工具，系统按步数自动巡检并在交付前复核',
          hybrid: '混合',
          hybridHint: '保留 consult_advisor 随时主动求助，同时按步数兜底巡检；只读探索权重低，写文件与连续报错会更快触发',
          intervalLabel: '巡检间隔',
          stepsUnit: '步',
          everySteps: n => `每 ${n} 步`,
          intervalEvery: '每',
          intervalStepDown: '减少步数',
          intervalStepUp: '增加步数',
          searchPlaceholder: '搜索模型或提供方…',
          clearSearch: '清除搜索',
          modelCount: (models, providers) => `${models} 个模型 · ${providers} 个提供方`,
          loading: '正在读取模型目录…',
          empty: '没有可用的模型路由。',
          noMatch: '没有匹配的模型。',
          error: '操作失败',
          refresh: '刷新模型',
          close: '关闭',
          effortLabel: '推理强度',
          effortDefault: '默认',
          effortNames: { off: '关闭', none: '关闭', minimal: '最低', low: '低', medium: '中', high: '高', xhigh: '极高', max: '最高' },
          durationMinutes: n => `${n} 分钟`,
          durationSeconds: n => `${n} 秒`,
          visionBadge: '视觉',
          largeCtxBadge: '大窗口·高用量',
          proactiveTag: '定期',
          cmdLabel: '顾问模型',
          cmdDesc: '选择或切换当前任务的顾问模型',
          cmdAdvanced: '打开顾问高级设置（推理强度 / 定期审阅）…',
          cmdAdvancedDetail: '配置介入方式、步数间隔与推理强度',
          waiting: '正在咨询顾问',
          periodicWaiting: '顾问定期巡检中',
          finalWaiting: '顾问交付复核中',
          waitedPrefix: '已等待',
          interruptHint: duration => `单次最长 ${duration}，发送消息或点击停止可打断`,
          noConcerns: '顾问定期巡检：没有发现问题',
          noConcernsManual: '顾问手动审阅：没有发现问题',
          noConcernsPlan: '顾问方案把关：方案可以提交',
          noConcernsRisk: '顾问风险前检：命令可以执行',
          unavailableHint: '顾问暂不可用',
          cancelledHint: '已取消本次顾问咨询',
          fallbackSuffix: ' · 备用路由',
          budgetPausedHint: '本任务顾问 Token 预算已达上限，自动审阅已暂停；手动审阅仍可用。',
          cancelAction: '取消咨询',
          reviewNow: '立即审阅',
          reviewNowHint: '让顾问现在审阅当前进展',
          cancelRunningHint: '中断正在进行的顾问咨询',
          planWaiting: '顾问方案把关中',
          riskWaiting: '顾问风险前检中',
          manualWaiting: '顾问手动审阅中',
          stuckWaiting: '顾问异常巡检中',
          progressSuffix: '字',
          thinking: '思考中',
          writing: '生成中',
          sameModelHint: '与当前主模型相同，建议换一个不同或更强的模型以获得交叉视角。',
          offShort: '已关闭',
          onShort: '已开启',
          statusOff: '未开启',
          enableForSession: '在此对话启用顾问',
          enableForNewChat: '为本次对话启用顾问',
          enableSwitchLabel: '启用顾问',
          defaultEnableNew: '新对话默认启用顾问',
          disableMidSessionWarn: '关闭后，本会话会立即移除顾问工具与协议指令（模型选择会保留，下次开启即恢复）；对话中途改动提示词可能影响后续提示词缓存的复用。',
          disableConfirm: '确认关闭',
          disableCancel: '取消',
          disabledHint: '顾问未开启。选择模型或打开开关即可在任意预设中使用顾问。',
          cmdEnable: '开启顾问（使用已保存的模型）',
          cmdEnableDetail: '为本会话启用顾问，不改变已选模型',
          cmdDisable: '关闭顾问（保留已选模型）',
          cmdDisableDetail: '停止顾问工具与自动审阅，下次可一键恢复',
          cmdPickModel: '选择模型并开启顾问…',
          restrictedBadge: '受限',
          restrictedHint: '受限模式：该顾问供应商被标记为不可信，只发送脱敏后的对话，不附带仓库 Diff、仓库规则、未跟踪文件摘录与图片。',
          chatRestrictedHint: '受限模式：该顾问只看到脱敏后的对话，不会附带仓库 Diff 或图片。',
          followDefault: '跟随全局默认',
          statsLabel: '本任务审阅',
          statsReviews: '次',
          statsConcerns: '无问题',
          statsAdvised: '建议',
          recentLabel: '审阅历史',
          adoptionLabel: '采纳率',
          severityBlocker: '阻断',
          severityMajor: '重要',
          severityMinor: '轻微',
          severityNone: '无问题',
          triggerLabel: '触发',
          requirementsLabel: '锚定需求清单',
          requirementsStale: '可能过期',
          requirementsPlaceholder: '每行一条需求（可手动修正顾问归纳的清单）…',
          requirementsSave: '保存需求',
          requirementsEdit: '编辑',
          requirementsHint: '从你的消息中归纳的需求，每次审阅都会附带核对；你手动修改的条目会被固定，不会被顾问覆盖。',
          compactionWaiting: '顾问核对压缩摘要中',
          compactionNoConcerns: '顾问压缩后核对：需求未丢失',
          triggerKinds: { consult: '按需咨询', periodic: '定期巡检', stuck: '异常巡检', final: '交付复核', plan: '方案把关', risk: '风险前检', manual: '手动审阅', compaction: '压缩后核对' },
          guidelinesLabel: '自定义审阅规则',
          guidelinesActive: '已启用',
          guidelinesDisabled: '本会话已禁用',
          guidelinesInherit: '跟随全局规则',
          guidelinesPlaceholder: '每行一条关注规则（如：关注并发安全、向后兼容、不改无关文件）…',
          guidelinesSave: '保存规则',
          guidelinesTemplates: '常用模板',
          templateMinimal: '最小改动',
          templateMinimalRule: '只做需求必需的最小改动，不重构无关代码。',
          templateConcurrency: '并发安全',
          templateConcurrencyRule: '检查并发安全：竞态、重入、共享状态与取消后的清理。',
          templateCompat: '向后兼容',
          templateCompatRule: '检查向后兼容：公开 API、配置项、数据格式与迁移路径。',
          templateSecurity: '安全边界',
          templateSecurityRule: '检查安全边界：输入校验、凭据与权限、越权与注入风险。',
          repoRulesBadge: '仓库规则',
          spendLabel: '本任务顾问用量',
          spendCalls: '次调用',
          spendInput: '输入',
          spendOutput: '输出',
          spendCached: '缓存',
          spendElapsed: '耗时',
          spendThinking: '思考',
          stepPrefix: '第',
          stepSuffix: '步',
          toolTitle: '咨询顾问',
          toolExpandedInput: '咨询问题',
          toolExpandedOutput: '顾问建议',
          toolRoundUsage: '本轮用量',
          toolBadgeRunning: '审阅中',
          toolBadgeDone: '已回复',
          toolBadgeNone: '无问题',
          toolBadgeUnavailable: '不可用',
          toolBadgeCancelled: '已取消',
          toolBadgeInterrupted: '已中断',
          toolLoading: '顾问正在阅读上下文与改动…',
          // v0.10.0
          tabSettings: '设置',
          tabChat: '追问顾问',
          chatHint: '直接向顾问提问当前会话的任何问题。顾问会看到主对话的最新转录稿；这里的问答不会写入主对话，也不影响审阅与门禁。',
          chatEmpty: '还没有向顾问提问。问问方案是否靠谱、某个风险是否真实，或请顾问解释上一轮建议。',
          chatPlaceholder: '向顾问提问…',
          chatSend: '发送',
          chatClear: '清空对话',
          chatInputLabel: '向顾问追问',
          chatKeyHint: 'Enter 发送 · Shift+Enter 换行',
          chatWaiting: '顾问正在回答…',
          chatYou: '你',
          chatAdvisor: '顾问',
          chatPrefillRound: n => `关于第 ${n} 轮建议：`,
          adopt: '采纳',
          ignore: '忽略',
          askAdvisor: '追问',
          adoptedBadge: '已采纳',
          dismissedBadge: '已忽略',
          adoptHint: '把「请按这条建议处理」作为你的消息发给主模型',
          ignoreHint: '告诉主模型忽略这条建议，继续推进任务',
          askHint: '在侧边对话里直接追问顾问',
          adviceBannerTitle: '顾问建议',
          exportReport: '导出报告',
          exportReportHint: '导出本任务的 Markdown 审阅报告（需求清单、审阅记录、表态、采纳与 diff --stat）',
          exportFailed: '导出报告失败',
          adaptiveInterval: n => `当前自适应间隔：${n} 步`,
          costSuffix: '估算',
          costBudgetPausedHint: (spent, limit) => `本任务顾问预估费用已达上限（约 ${spent}${limit === undefined ? '' : ` / ${limit}`}），自动审阅已暂停；手动审阅仍可用。`,
          costBudgetNotice: '费用',
          budgetReasonTokens: 'Token',
          notifyLabel: '后台通知',
          notifyHint: '窗口在后台时，对阻断级建议、顾问熔断与超时发送系统通知。',
          notifyUnsupported: '当前浏览器不支持系统通知。',
          notifyDenied: '系统通知权限已被浏览器阻止，请在浏览器站点设置中允许。',
          notifyRequesting: '正在请求通知权限…',
          notifyOn: '已开启',
          notifyOff: '已关闭',
          notifyTitleBlocker: '顾问发现阻断级问题',
          notifyTitleBreaker: '顾问已连续不可用',
          notifyTitleTimeout: '顾问咨询超时',
          notifyBodyBlocker: (route, summary) => `${route ? `${route} · ` : ''}${summary || '请查看顾问建议并处理后再交付。'}`,
          notifyBodyBreaker: model => `连续失败后已暂停自动审阅${model ? `（${model}）` : ''}，请检查顾问模型或网络。`,
          notifyBodyTimeout: (model, timeout) => `${model ? `${model} · ` : ''}单次咨询超过 ${timeout || '300 秒'}未完成。`,
      },
      en: {
          pick: 'Choose advisor',
          seat: 'Advisor',
          noneShort: 'None',
          noneRow: 'None (disable advisor)',
          noneDesc: 'Keep the current preset’s capabilities without calling an advisor model',
          title: 'Advisor settings',
          detail: 'The main model sends the full conversation (including tool results and images) to this model at key moments; custom providers or third-party models receive those contents. The advisor returns advice only and cannot act.',
          detailShort: 'The advisor reviews the full conversation (including tool results and images) and only gives advice — it cannot change files or run commands.',
          dataScope: 'Data scope',
          scopeSessionOnly: 'Changes apply to this chat only.',
          alsoDefault: 'Also set as default for new chats',
          modelLabel: 'Advisor model',
          changeModel: 'Change',
          advancedLabel: 'Advanced & history',
          backToSettings: 'Back to settings',
          moreActions: 'More actions',
          done: 'Done',
          chatUnavailableBlank: 'Available after the conversation starts.',
          chatUnavailableEnable: 'Enable the advisor to ask follow-up questions.',
          chatUnavailableModel: 'Choose an advisor model to ask follow-up questions.',
          chatUnavailableBoth: 'Enable the advisor and choose a model to ask follow-up questions.',
          interventionLabel: 'Intervention',
          onDemand: 'On demand',
          onDemandHint: 'Main model calls consult_advisor at key checkpoints',
          proactive: 'Periodic review',
          proactiveHint: 'Hides the tool; runtime inspects on a weighted step count and before completion',
          hybrid: 'Hybrid',
          hybridHint: 'Keeps consult_advisor for on-demand help AND runs a periodic backstop; reads cost less, writes and repeated failures trigger sooner',
          intervalLabel: 'Every',
          stepsUnit: 'steps',
          everySteps: n => `every ${n} steps`,
          intervalEvery: 'Every',
          intervalStepDown: 'Decrease steps',
          intervalStepUp: 'Increase steps',
          searchPlaceholder: 'Search models or providers…',
          clearSearch: 'Clear search',
          modelCount: (models, providers) => `${models} models · ${providers} providers`,
          loading: 'Loading model directory…',
          empty: 'No model routes are available.',
          noMatch: 'No matching models.',
          error: 'Action failed',
          refresh: 'Refresh',
          close: 'Close',
          effortLabel: 'Effort',
          effortDefault: 'default',
          // English keeps the raw routing values (identity map for key parity).
          effortNames: { off: 'off', none: 'none', minimal: 'minimal', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' },
          durationMinutes: n => `${n} min`,
          durationSeconds: n => `${n}s`,
          visionBadge: 'Vision',
          largeCtxBadge: 'Large ctx·higher cost',
          proactiveTag: 'Periodic',
          cmdLabel: 'Advisor',
          cmdDesc: 'Choose or switch the advisor model for this task',
          cmdAdvanced: 'Open advisor settings (reasoning effort / periodic review)…',
          cmdAdvancedDetail: 'Configure intervention mode, interval, and reasoning effort',
          waiting: 'Consulting advisor',
          periodicWaiting: 'Advisor periodic check',
          finalWaiting: 'Advisor pre-delivery review',
          waitedPrefix: 'waiting',
          interruptHint: duration => `up to ${duration}; send a message or stop to interrupt`,
          noConcerns: 'Advisor periodic check: no concerns found',
          noConcernsManual: 'Advisor manual review: no concerns found',
          noConcernsPlan: 'Advisor plan review: the plan may be submitted',
          noConcernsRisk: 'Advisor risk pre-check: the command may run',
          unavailableHint: 'Advisor unavailable',
          cancelledHint: 'Advisor consultation cancelled',
          fallbackSuffix: ' · backup route',
          budgetPausedHint: 'This task reached its advisor token budget: automatic reviews are paused, manual review still works.',
          cancelAction: 'Cancel',
          reviewNow: 'Review now',
          reviewNowHint: 'Ask the advisor to review the current progress',
          cancelRunningHint: 'Interrupt the running advisor consultation',
          planWaiting: 'Advisor reviewing the plan',
          riskWaiting: 'Advisor risk pre-check',
          manualWaiting: 'Advisor reviewing on request',
          stuckWaiting: 'Advisor stuck check',
          progressSuffix: ' chars',
          thinking: 'thinking',
          writing: 'writing',
          sameModelHint: 'Same model as the main agent — pick a different one for a real second opinion.',
          offShort: 'Off',
          onShort: 'On',
          statusOff: 'Off',
          enableForSession: 'Enable advisor for this chat',
          enableForNewChat: 'Enable advisor for this chat',
          enableSwitchLabel: 'Enable advisor',
          defaultEnableNew: 'Enable advisor by default for new chats',
          disableMidSessionWarn: 'Turning off removes the advisor tools and protocol from this session immediately (the chosen model is kept for the next enable). Changing prompts mid-conversation may affect prompt-cache reuse.',
          disableConfirm: 'Turn off',
          disableCancel: 'Cancel',
          disabledHint: 'Advisor is off. Pick a model or turn it on to use the advisor in any preset.',
          cmdEnable: 'Turn advisor on (use saved model)',
          cmdEnableDetail: 'Enable the advisor for this session without changing the saved model',
          cmdDisable: 'Turn advisor off (keep saved model)',
          cmdDisableDetail: 'Stop advisor tools and automatic reviews; one click restores it',
          cmdPickModel: 'Pick a model and enable advisor…',
          restrictedBadge: 'Restricted',
          restrictedHint: 'Restricted mode: this advisor provider is marked untrusted. Only the redacted conversation is sent — no repository diff, repository rules, untracked file excerpts or images.',
          chatRestrictedHint: 'Restricted mode: this advisor only sees the redacted conversation, without the repository diff or images.',
          followDefault: 'Follow the global default',
          statsLabel: 'Reviews',
          statsReviews: 'total',
          statsConcerns: 'no concerns',
          statsAdvised: 'advised',
          recentLabel: 'Review history',
          adoptionLabel: 'Adoption',
          severityBlocker: 'blocker',
          severityMajor: 'major',
          severityMinor: 'minor',
          severityNone: 'none',
          triggerLabel: 'trigger',
          requirementsLabel: 'Anchored requirements',
          requirementsStale: 'possibly stale',
          requirementsPlaceholder: 'One requirement per line (correct the advisor\'s list if needed)…',
          requirementsSave: 'Save requirements',
          requirementsEdit: 'Edit',
          requirementsHint: 'Requirements derived from your messages; every review checks against them. Items you edit are pinned and never overwritten by the advisor.',
          compactionWaiting: 'Advisor auditing the compaction',
          compactionNoConcerns: 'Post-compaction audit: requirements preserved',
          triggerKinds: { consult: 'consult', periodic: 'periodic', stuck: 'stuck', final: 'final', plan: 'plan', risk: 'risk', manual: 'manual', compaction: 'compaction' },
          guidelinesLabel: 'Custom review rules',
          guidelinesActive: 'active',
          guidelinesDisabled: 'disabled here',
          guidelinesInherit: 'Use global rules',
          guidelinesPlaceholder: 'One rule per line (e.g. check concurrency safety, keep API backwards compatible)…',
          guidelinesSave: 'Save rules',
          guidelinesTemplates: 'Quick templates',
          templateMinimal: 'Minimal diff',
          templateMinimalRule: 'Change only what the requirement needs; do not refactor unrelated code.',
          templateConcurrency: 'Concurrency',
          templateConcurrencyRule: 'Check concurrency safety: races, reentrancy, shared state and cleanup after cancellation.',
          templateCompat: 'Backward compat',
          templateCompatRule: 'Check backward compatibility: public API, config keys, data formats and migration paths.',
          templateSecurity: 'Security',
          templateSecurityRule: 'Check the security boundary: input validation, credentials and permissions, privilege and injection risks.',
          repoRulesBadge: 'repo rules',
          spendLabel: 'Advisor spend (this task)',
          spendCalls: 'calls',
          spendInput: 'in',
          spendOutput: 'out',
          spendCached: 'cached',
          spendElapsed: 'took',
          spendThinking: 'thinking',
          stepPrefix: 'step ',
          stepSuffix: '',
          toolTitle: 'Consulting advisor',
          toolExpandedInput: 'Question',
          toolExpandedOutput: 'Advice',
          toolRoundUsage: 'Round usage',
          toolBadgeRunning: 'Reviewing',
          toolBadgeDone: 'Answered',
          toolBadgeNone: 'No concerns',
          toolBadgeUnavailable: 'Unavailable',
          toolBadgeCancelled: 'Cancelled',
          toolBadgeInterrupted: 'Interrupted',
          toolLoading: 'The advisor is reading the conversation and changes…',
          // v0.10.0
          tabSettings: 'Settings',
          tabChat: 'Ask advisor',
          chatHint: 'Ask the advisor directly about this conversation. It sees the latest main transcript; nothing said here is written to the main conversation or affects reviews or gates.',
          chatEmpty: 'No questions yet. Ask whether a plan is sound, whether a risk is real, or ask the advisor to explain earlier advice.',
          chatPlaceholder: 'Ask the advisor…',
          chatSend: 'Send',
          chatClear: 'Clear conversation',
          chatInputLabel: 'Ask the advisor a follow-up question',
          chatKeyHint: 'Enter sends · Shift+Enter adds a line',
          chatWaiting: 'Advisor is answering…',
          chatYou: 'You',
          chatAdvisor: 'Advisor',
          chatPrefillRound: n => `About the round ${n} advice: `,
          adopt: 'Adopt',
          ignore: 'Dismiss',
          askAdvisor: 'Ask',
          adoptedBadge: 'Adopted',
          dismissedBadge: 'Dismissed',
          adoptHint: 'Send “please act on this advice” to the main model as your message',
          ignoreHint: 'Tell the main model to ignore this advice and continue',
          askHint: 'Ask the advisor directly in the side conversation',
          adviceBannerTitle: 'Advisor advice',
          exportReport: 'Export report',
          exportReportHint: 'Export this task\'s Markdown review report (requirements, review history, stances, adoption and diff --stat)',
          exportFailed: 'Report export failed',
          adaptiveInterval: n => `Current adaptive interval: ${n} steps`,
          costSuffix: 'est.',
          costBudgetPausedHint: (spent, limit) => `This task reached its advisor estimated-cost cap (~${spent}${limit === undefined ? '' : ` / ${limit}`}): automatic reviews are paused, manual review still works.`,
          costBudgetNotice: 'Cost',
          budgetReasonTokens: 'token',
          notifyLabel: 'Background notifications',
          notifyHint: 'While the window is in the background, send a system notification for blocker advice, advisor circuit-breaker trips and timeouts.',
          notifyUnsupported: 'This browser does not support system notifications.',
          notifyDenied: 'Notification permission is blocked by the browser; allow it in the site settings.',
          notifyRequesting: 'Requesting notification permission…',
          notifyOn: 'On',
          notifyOff: 'Off',
          notifyTitleBlocker: 'Advisor found a blocker',
          notifyTitleBreaker: 'Advisor is unavailable',
          notifyTitleTimeout: 'Advisor consultation timed out',
          notifyBodyBlocker: (route, summary) => `${route ? `${route} · ` : ''}${summary || 'Review the advice and address it before delivering.'}`,
          notifyBodyBreaker: model => `Automatic reviews are paused after repeated failures${model ? ` (${model})` : ''}. Check the advisor model or network.`,
          notifyBodyTimeout: (model, timeout) => `${model ? `${model} · ` : ''}A consultation exceeded ${timeout || '300 seconds'}.`,
      },
    }
    let copy = copies[browserZh ? 'zh' : 'en']

    // v1.4.3 (UI-27): stable ids that tie the two dialog tabs to the single
    // rendered tabpanel, so `aria-controls` / `aria-labelledby` stay in sync.
    const DIALOG_TAB_IDS = {
      settings: 'dsh-adv-tab-settings',
      chat: 'dsh-adv-tab-chat',
      panel: 'dsh-adv-tabpanel',
    }

    /**
     * FEAT-8: one-click review-rule templates.
     *
     * Each entry contributes exactly one line to the rules draft, so toggling it
     * off removes just that line and never clobbers anything the user typed.
     */
    function reviewTemplates(copy) {
      return [
        { id: 'minimal', label: copy.templateMinimal, rule: copy.templateMinimalRule },
        { id: 'concurrency', label: copy.templateConcurrency, rule: copy.templateConcurrencyRule },
        { id: 'compat', label: copy.templateCompat, rule: copy.templateCompatRule },
        { id: 'security', label: copy.templateSecurity, rule: copy.templateSecurityRule },
      ]
    }

    /** Whether a rule line is present in the draft (trimmed, line-based). */
    function draftHasRule(draft, rule) {
      return String(draft).split('\n').some(line => line.trim() === rule)
    }

    /** Add or remove one rule line, keeping the user's own lines untouched. */
    function toggleRuleLine(draft, rule) {
      const lines = String(draft).length === 0 ? [] : String(draft).split('\n')
      const kept = lines.filter(line => line.trim() !== rule && !(line.trim() === '' && lines.length === 1))
      if (!draftHasRule(draft, rule)) {
        kept.push(rule)
        return kept.join('\n')
      }
      return kept.join('\n')
    }

    const css = `
      /* v1.3.1 · UI-09 button variants: secondary (default .dsh-adv-btn), primary, ghost, icon; size modifiers only change dimensions */
      .dsh-adv-btn{display:inline-flex;align-items:center;justify-content:center;gap:4px;box-sizing:border-box;min-height:32px;padding:4px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:1.5;cursor:pointer;white-space:nowrap;flex:none}
      .dsh-adv-btn:hover{background:var(--dsw-alias-interactive-bg-hover)}
      .dsh-adv-btn:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
      .dsh-adv-btn:disabled{opacity:.5;cursor:default}
      .dsh-adv-btn-sm{min-height:32px;padding:4px 8px;font-size:12px;line-height:1.5}
      .dsh-adv-primary{border-color:transparent;background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground);font-weight:600}
      .dsh-adv-primary:hover{background:var(--dsw-alias-button-primary-hover)}
      .dsh-adv-primary:active{background:var(--dsw-alias-button-primary-dimmed)}
      .dsh-adv-primary:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
      .dsh-adv-primary:disabled{opacity:.5;cursor:default;background:var(--dsw-alias-button-primary-dimmed);color:var(--dsw-alias-label-primary)}
      .dsh-adv-ghost{border-color:transparent;background:transparent;color:var(--dsw-alias-label-secondary)}
      .dsh-adv-ghost:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
      .dsh-adv-icon{width:32px;min-height:32px;padding:0;gap:0}
      .dsh-adv-icon-sm{width:32px;min-height:32px;padding:0;gap:0}
      .dsh-adv-action-btn[data-kind=adopt]{border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 55%,var(--dsw-alias-label-primary));color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 55%,var(--dsw-alias-label-primary))}
      .dsh-adv-action-done{font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary);padding:4px 0 0}
      .dsh-adv-entry-actions,.dsh-adv-tool-actions,.dsh-adv-dock-actions{display:flex;align-items:center;gap:4px;flex-wrap:wrap;padding:4px 0 0}

      /* v1.3.1 · type scale: 12 (aux/badge) · 13 (body) · 14 (section/group) · 20 (dialog title); body line-height 1.5 */
      /* v1.3.3 · UI-17: one pill language for off / on / running — text + icon + colour */
      .dsh-adv-pill{display:inline-flex;align-items:center;gap:8px;min-height:32px;padding:4px 8px 4px 12px;border-radius:999px;border:1px solid transparent;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:1.4;cursor:pointer;white-space:nowrap;max-width:240px;transition:background-color .12s,border-color .12s,color .12s}
      /* DSH's titleRow is an inline-size container with clipped non-shrinking actions: the header cap follows it so the title keeps its room. */
      .dsh-adv-pill[data-placement=header]{max-width:200px;max-width:min(200px,30cqw)}
      @container (max-width: 620px){.dsh-adv-pill[data-placement=header] .dsh-adv-pill-tag:not([data-warn=true]){display:none}}
      .dsh-adv-pill:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
      .dsh-adv-pill:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
      .dsh-adv-pill[data-state=on]{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 55%,var(--dsw-alias-label-primary));background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 12%,transparent);color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 55%,var(--dsw-alias-label-primary))}
      .dsh-adv-pill[data-state=on]:hover{background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 18%,transparent)}
      /* A real blue fill in both themes; mixing with label-primary deepens it in light and lightens it in dark so label-primary-foreground keeps 5:1+ */
      .dsh-adv-pill[data-state=running]{border-color:transparent;background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 88%,var(--dsw-alias-label-primary));color:var(--dsw-alias-label-primary-foreground)}
      .dsh-adv-pill[data-state=running]:hover{background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 80%,var(--dsw-alias-label-primary))}
      .dsh-adv-pill-name{min-width:0;overflow:hidden;text-overflow:ellipsis}
      .dsh-adv-pill>svg{flex:none}
      .dsh-adv-pill-tag{display:inline-flex;align-items:center;min-height:24px;font-size:12px;line-height:1.4;padding:0 8px;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 14%,transparent);color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 50%,var(--dsw-alias-label-primary));flex:none}
      .dsh-adv-pill-tag[data-warn=true]{background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 15%,transparent);color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 40%,var(--dsw-alias-label-primary))}
      .dsh-adv-pill-chev{flex:none;opacity:.65}
      .dsh-adv-pill[data-state=running] .dsh-adv-pill-chev{opacity:.9}
      .dsh-adv-spinner{flex:none;animation:dsh-adv-spin .9s linear infinite}
      @keyframes dsh-adv-spin{to{transform:rotate(360deg)}}
      @media (prefers-reduced-motion: reduce){.dsh-adv-spinner{animation:none}}
      .dsh-adv-disable-confirm{margin:0;padding:12px;border-radius:var(--dsw-radius-sm);border:1px solid color-mix(in srgb,var(--dsw-alias-state-warn-primary) 55%,var(--dsw-alias-label-primary));background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 8%,transparent);font-size:13px;line-height:1.5}
      .dsh-adv-disable-confirm-actions{display:flex;gap:8px;margin-top:8px}

      .dsh-adv-menu-cell{box-sizing:border-box;border-radius:var(--dsw-radius-md);width:auto;min-width:100%;min-height:36px;color:var(--dsw-alias-label-primary);cursor:pointer;text-align:left;background:transparent;border:none;align-items:center;gap:8px;padding:4px 8px;font:inherit;font-size:13px;line-height:1.5;display:flex}
      .dsh-adv-menu-cell:hover,.dsh-adv-menu-cell:focus-visible{background:var(--dsw-alias-interactive-bg-hover)}
      .dsh-adv-menu-cell:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:-2px}
      .dsh-adv-menu-cell:disabled{opacity:.5;cursor:default}
      .dsh-adv-menu-label{white-space:nowrap;flex:none}
      .dsh-adv-menu-val{text-overflow:ellipsis;white-space:nowrap;text-align:right;min-width:0;color:var(--dsw-alias-label-secondary);flex:auto;overflow:hidden;font-size:12px;line-height:1.5}
      .dsh-adv-menu-chev{width:12px;height:12px;color:var(--dsw-alias-menu-icon);flex:none}

      /* v1.3.3 · UI-19: two-line dock; every state carries text + icon + colour, never colour alone */
      /* v1.3.3 follow-up: the small dock rides the composer input dock (above the input card), centred like the GoalBar card. */
      .dsh-adv-dock{display:flex;align-items:flex-start;gap:8px;box-sizing:border-box;width:max-content;max-width:min(720px,calc(100% - 32px));margin:0 auto;padding:8px 12px;border-radius:var(--dsw-radius-md);border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-module-platform);font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary);box-shadow:0 8px 24px rgba(0,0,0,.14)}
      .dsh-adv-dock-icon{display:inline-flex;flex:none;align-items:center;justify-content:center;width:20px;height:20px}
      .dsh-adv-dock-main{display:flex;flex:1 1 auto;flex-direction:column;gap:4px;min-width:0}
      .dsh-adv-dock-title{display:flex;flex-wrap:wrap;align-items:center;gap:4px;min-width:0;font-size:13px;font-weight:600;line-height:1.5;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere}
      .dsh-adv-dock-elapsed{font-weight:400;color:var(--dsw-alias-label-secondary)}
      .dsh-adv-dock-meta{min-width:0;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
      .dsh-adv-dock[data-state=running] .dsh-adv-dock-icon{color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 55%,var(--dsw-alias-label-primary))}
      /* Titles stay label-primary (9:1+) in both themes; the icon carries a readable mix of the semantic hue. */
      .dsh-adv-dock[data-state=no_concerns]{border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 55%,var(--dsw-alias-label-primary));background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 10%,var(--dsw-alias-bg-module-platform))}
      .dsh-adv-dock[data-state=no_concerns] .dsh-adv-dock-icon{color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 55%,var(--dsw-alias-label-primary))}
      .dsh-adv-dock[data-state=cancelled]{border-color:var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-secondary)}
      .dsh-adv-dock[data-state=cancelled] .dsh-adv-dock-icon,.dsh-adv-dock[data-state=cancelled] .dsh-adv-dock-title{color:var(--dsw-alias-label-secondary)}
      .dsh-adv-dock[data-state=unavailable]{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 55%,var(--dsw-alias-label-primary));background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 8%,var(--dsw-alias-bg-module-platform))}
      .dsh-adv-dock[data-state=unavailable] .dsh-adv-dock-icon{color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 55%,var(--dsw-alias-label-primary))}
      .dsh-adv-dock[data-state=advice]{border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 55%,var(--dsw-alias-label-primary));background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 10%,var(--dsw-alias-bg-module-platform))}
      .dsh-adv-dock[data-state=advice] .dsh-adv-dock-icon{color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 55%,var(--dsw-alias-label-primary))}
      .dsh-adv-dock[data-state=blocker]{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 55%,var(--dsw-alias-label-primary));background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 9%,var(--dsw-alias-bg-module-platform))}
      .dsh-adv-dock[data-state=blocker] .dsh-adv-dock-icon{color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 55%,var(--dsw-alias-label-primary))}
      .dsh-adv-dock>.dsh-adv-dock-actions{flex:none;padding:0}
      .dsh-adv-review-now{flex:none}

      .dsh-adv-overlay{position:fixed;inset:0;z-index:9999;display:grid;place-items:center;background:rgba(0,0,0,.38);padding:16px;box-sizing:border-box}
      .dsh-adv-dialog{width:min(600px,calc(100vw - 32px));height:min(88vh,760px);max-height:calc(100vh - 32px);min-height:0;box-sizing:border-box;display:flex;flex-direction:column;overflow:hidden;border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.5;box-shadow:0 24px 64px rgba(0,0,0,.32);border:1px solid var(--dsw-alias-border-l2)}
      .dsh-adv-head{flex:none;display:flex;flex-direction:column;gap:4px;padding:16px 20px 12px;border-bottom:1px solid var(--dsw-alias-border-l1)}
      .dsh-adv-head-top{display:flex;align-items:flex-start;gap:12px}
      .dsh-adv-head h2{margin:0;flex:1 1 auto;min-width:0;font-size:20px;font-weight:600;line-height:1.3}
      .dsh-adv-close{margin-left:auto;font-size:20px;line-height:1;color:var(--dsw-alias-label-secondary)}
      .dsh-adv-scope-help{min-width:0}
      .dsh-adv-scope-summary{display:flex;align-items:baseline;gap:8px;min-height:32px;list-style:none;cursor:pointer;user-select:none;font-size:13px;line-height:1.5;color:var(--dsw-alias-label-secondary)}
      .dsh-adv-scope-summary::-webkit-details-marker{display:none}
      .dsh-adv-scope-summary:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px;border-radius:var(--dsw-radius-sm)}
      .dsh-adv-head-short{min-width:0}
      .dsh-adv-dock-close{font-size:14px}
      .dsh-adv-scope-link{flex:none;font-size:12px;font-weight:600;line-height:1.5;color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 55%,var(--dsw-alias-label-primary));text-decoration:underline;text-underline-offset:2px;white-space:nowrap}
      .dsh-adv-scope-help[open] .dsh-adv-scope-link{text-decoration:none}
      .dsh-adv-head-detail{margin:8px 0 0;font-size:13px;line-height:1.5;color:var(--dsw-alias-label-secondary)}

      .dsh-adv-statusbar{flex:none;display:flex;align-items:center;gap:12px;min-width:0;padding:8px 20px;border-bottom:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base)}
      .dsh-adv-status-main{display:flex;align-items:center;gap:4px;flex:1 1 auto;min-width:0;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden}
      .dsh-adv-status-dot{width:8px;height:8px;border-radius:999px;flex:none;box-sizing:border-box;border:1.5px solid var(--dsw-alias-label-tertiary);background:transparent}
      .dsh-adv-statusbar[data-enabled=true] .dsh-adv-status-dot{border-color:var(--dsw-alias-state-business-primary);background:var(--dsw-alias-state-business-primary)}
      .dsh-adv-status-seat{flex:none;font-weight:600;color:var(--dsw-alias-label-primary)}
      .dsh-adv-status-state{flex:none}
      .dsh-adv-statusbar[data-enabled=true] .dsh-adv-status-state{color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 55%,var(--dsw-alias-label-primary))}
      .dsh-adv-status-sep{flex:none;color:var(--dsw-alias-label-secondary)}
      .dsh-adv-status-model{flex:0 1 auto;min-width:0;min-height:32px;border:0;padding:4px 0;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-weight:600;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .dsh-adv-status-model:hover{text-decoration:underline}
      .dsh-adv-status-model:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:-2px;border-radius:var(--dsw-radius-sm)}
      .dsh-adv-status-meta{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}
      .dsh-adv-switch{position:relative;flex:none;width:44px;height:32px;box-sizing:border-box;padding:0;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-interactive-bg-hover);color:inherit;font:inherit;cursor:pointer;transition:background-color .15s,border-color .15s}
      .dsh-adv-switch-thumb{position:absolute;top:6px;left:4px;display:block;width:18px;height:18px;border-radius:999px;background:var(--dsw-alias-label-secondary);transition:transform .15s,background-color .15s}
      .dsh-adv-switch[aria-checked=true]{background:var(--dsw-alias-state-business-primary);border-color:var(--dsw-alias-state-business-primary)}
      .dsh-adv-switch[aria-checked=true] .dsh-adv-switch-thumb{transform:translateX(16px);background:var(--dsw-alias-label-on-color)}
      .dsh-adv-switch:hover{border-color:var(--dsw-alias-state-business-primary)}
      .dsh-adv-switch:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
      .dsh-adv-switch:disabled{opacity:.5;cursor:default}

      .dsh-adv-tabs{flex:none;display:flex;gap:4px;padding:8px 20px 0;border-bottom:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base)}
      .dsh-adv-tab{border:0;background:transparent;color:var(--dsw-alias-label-secondary);min-height:36px;padding:8px 12px;font:inherit;font-size:13px;line-height:1.5;cursor:pointer;border-bottom:2px solid transparent;border-radius:var(--dsw-radius-sm) var(--dsw-radius-sm) 0 0}
      .dsh-adv-tab[aria-selected=true]{color:var(--dsw-alias-label-primary);border-bottom-color:var(--dsw-alias-state-business-primary);font-weight:600}
      .dsh-adv-tab:hover{background:var(--dsw-alias-interactive-bg-hover)}
      .dsh-adv-tab:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:-2px}
      .dsh-adv-tab[aria-disabled=true]{color:var(--dsw-alias-label-tertiary);cursor:not-allowed}
      .dsh-adv-tab[aria-disabled=true]:hover{background:transparent}
      .dsh-adv-tab-reason{flex:none;padding:4px 20px 8px;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-base);border-bottom:1px solid var(--dsw-alias-border-l1)}

      .dsh-adv-body{flex:1 1 0%;min-height:0;min-width:0;overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column}
      .dsh-adv-overview{padding:16px 20px 20px;gap:16px}
      .dsh-adv-overview>*{flex-shrink:0}
      .dsh-adv-models{padding:0;scroll-padding-top:calc(var(--dsh-adv-sticky-top,81px) + 36px)}
      .dsh-adv-models>*{flex-shrink:0}
      .dsh-adv-models-head{display:flex;align-items:center;gap:12px;padding:12px 20px 0}
      .dsh-adv-models-title{font-size:14px;font-weight:600;line-height:1.5;color:var(--dsw-alias-label-primary)}
      .dsh-adv-back-btn{flex:none}
      .dsh-adv-model-row{display:flex;align-items:center;gap:8px;width:100%;box-sizing:border-box;padding:12px;border-radius:var(--dsw-radius-md);border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:1.5;text-align:left;cursor:pointer}
      .dsh-adv-model-row:hover{background:var(--dsw-alias-interactive-bg-hover)}
      .dsh-adv-model-row:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
      .dsh-adv-model-row-main{display:flex;align-items:center;gap:8px;min-width:0;flex:1 1 auto}
      .dsh-adv-field-label{flex:none;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary)}
      .dsh-adv-model-row-value{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
      .dsh-adv-model-row-action{flex:none;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary)}

      .dsh-adv-section-label{font-size:14px;font-weight:600;line-height:1.5;color:var(--dsw-alias-label-primary)}
      .dsh-adv-mode{display:flex;flex-direction:column;gap:8px}
      .dsh-adv-mode-cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
      .dsh-adv-mode-card{display:flex;flex-direction:column;gap:4px;box-sizing:border-box;padding:12px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;text-align:left;cursor:pointer;transition:background-color .12s,border-color .12s}
      .dsh-adv-mode-card:hover{background:var(--dsw-alias-interactive-bg-hover)}
      .dsh-adv-mode-card:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
      .dsh-adv-mode-card[aria-checked=true]{border-color:var(--dsw-alias-state-business-primary);background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 8%,transparent);box-shadow:inset 0 0 0 1px var(--dsw-alias-state-business-primary)}
      .dsh-adv-mode-card:disabled{opacity:.5;cursor:default}
      .dsh-adv-mode-card-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
      .dsh-adv-mode-card-title{font-size:13px;font-weight:600;line-height:1.5}
      .dsh-adv-mode-mark{position:relative;flex:none;width:16px;height:16px;box-sizing:border-box;border-radius:999px;border:1.5px solid var(--dsw-alias-label-tertiary)}
      .dsh-adv-mode-card[aria-checked=true] .dsh-adv-mode-mark{border-color:var(--dsw-alias-state-business-primary)}
      .dsh-adv-mode-card[aria-checked=true] .dsh-adv-mode-mark::after{content:'';position:absolute;inset:3px;border-radius:999px;background:var(--dsw-alias-state-business-primary)}
      .dsh-adv-mode-card-desc{font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}

      .dsh-adv-intervals{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
      .dsh-adv-interval-label{font-size:14px;font-weight:600;line-height:1.5;color:var(--dsw-alias-label-primary)}
      .dsh-adv-stepper{display:inline-flex;align-items:center;gap:4px}
      .dsh-adv-int-input{width:56px;height:32px;box-sizing:border-box;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base);color:inherit;border-radius:var(--dsw-radius-sm);padding:0 4px;font:inherit;font-size:13px;line-height:1.5;outline:none;text-align:center;appearance:textfield;-moz-appearance:textfield}
      .dsh-adv-int-input::-webkit-outer-spin-button,.dsh-adv-int-input::-webkit-inner-spin-button{-webkit-appearance:none;margin:0}
      .dsh-adv-int-input:focus-visible{border-color:var(--dsw-alias-state-business-primary);outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
      .dsh-adv-interval-unit{font-size:13px;line-height:1.5;color:var(--dsw-alias-label-secondary)}

      .dsh-adv-advanced{display:flex;flex-direction:column;gap:8px;margin-top:0;padding-top:12px;border-top:1px solid var(--dsw-alias-border-l1)}
      .dsh-adv-advanced>summary{cursor:pointer;user-select:none;font-size:13px;line-height:1.5;font-weight:600;color:var(--dsw-alias-label-secondary);padding:8px 0}
      .dsh-adv-advanced>summary:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px;border-radius:var(--dsw-radius-sm)}
      .dsh-adv-advanced[open]>summary{color:var(--dsw-alias-label-primary)}
      .dsh-adv-advanced-body{display:flex;flex-direction:column;gap:12px;padding-top:8px}
      .dsh-adv-advanced-body>*{flex-shrink:0}
      .dsh-adv-history-row{display:flex;align-items:flex-start;gap:8px}
      .dsh-adv-history-row>:first-child{flex:1 1 auto;min-width:0}
      .dsh-adv-recent-title{font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary)}
      .dsh-adv-more{position:relative;flex:none;margin-left:auto}
      .dsh-adv-more-trigger{list-style:none;cursor:pointer;user-select:none;font-size:14px;line-height:1}
      .dsh-adv-more-trigger::-webkit-details-marker{display:none}
      .dsh-adv-more[open] .dsh-adv-more-trigger{background:var(--dsw-alias-interactive-bg-hover)}
      .dsh-adv-more-list{position:absolute;right:0;top:32px;z-index:2;min-width:136px;padding:4px;display:flex;flex-direction:column;gap:4px;border-radius:var(--dsw-radius-md);border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-module-platform);box-shadow:0 8px 24px rgba(0,0,0,.18)}
      .dsh-adv-more-list .dsh-adv-btn{justify-content:flex-start;border-color:transparent;white-space:nowrap;text-align:left}

      .dsh-adv-search-wrap{flex:none;position:sticky;top:0;z-index:2;padding:12px 20px 8px;background:var(--dsw-alias-bg-module-platform);border-bottom:1px solid var(--dsw-alias-border-l1)}
      .dsh-adv-search-row{display:flex;align-items:center;gap:8px}
      .dsh-adv-search-field{position:relative;display:flex;align-items:center;flex:1 1 auto;min-width:0}
      .dsh-adv-search-icon{position:absolute;left:12px;top:50%;transform:translateY(-50%);display:inline-flex;color:var(--dsw-alias-label-tertiary);pointer-events:none}
      .dsh-adv-search-clear{position:absolute;right:4px;top:50%;transform:translateY(-50%)}
      .dsh-adv-search-meta{margin-top:4px;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary)}
      .dsh-adv-search{width:100%;box-sizing:border-box;border-radius:var(--dsw-radius-sm);border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base);color:inherit;padding:8px 12px;font:inherit;font-size:13px;line-height:1.5;outline:none}
      .dsh-adv-search:focus-visible{border-color:var(--dsw-alias-state-business-primary);outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
      .dsh-adv-search-field .dsh-adv-search{flex:1 1 auto;width:auto;min-width:0;padding-left:36px;padding-right:36px}
      .dsh-adv-search::-webkit-search-cancel-button,.dsh-adv-search::-webkit-search-decoration{-webkit-appearance:none;appearance:none;display:none}

      .dsh-adv-list{padding:4px 0 8px}
      .dsh-adv-status{padding:12px 20px;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary)}
      .dsh-adv-empty{display:flex;align-items:center;gap:8px}
      .dsh-adv-empty-icon{flex:none;color:var(--dsw-alias-label-tertiary)}
      .dsh-adv-error{flex:none;padding:8px 20px;font-size:12px;line-height:1.5;color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 55%,var(--dsw-alias-label-primary))}
      .dsh-adv-group{padding:4px 0 8px}
      .dsh-adv-group h3{position:sticky;top:var(--dsh-adv-sticky-top,81px);z-index:1;margin:0;padding:8px 20px 4px;font-size:14px;font-weight:600;line-height:1.5;letter-spacing:.02em;text-transform:uppercase;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-module-platform)}
      .dsh-adv-row{display:flex;align-items:center;gap:12px;width:100%;border:0;background:transparent;color:inherit;text-align:left;padding:8px 20px;font:inherit;font-size:13px;line-height:1.5;cursor:pointer}
      .dsh-adv-row:hover{background:var(--dsw-alias-interactive-bg-hover)}
      .dsh-adv-row:focus-visible{background:var(--dsw-alias-interactive-bg-hover);outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:-2px}
      .dsh-adv-row[aria-current=true]{background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 7%,transparent);box-shadow:inset 2px 0 0 0 var(--dsw-alias-state-business-primary)}
      .dsh-adv-row[data-active=true]{background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 13%,transparent)}
      .dsh-adv-recent{font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary)}
      .dsh-adv-recent summary{cursor:pointer;user-select:none;padding:8px 0}
      .dsh-adv-recent summary:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px;border-radius:var(--dsw-radius-sm)}
      .dsh-adv-recent-item{padding:4px 0;color:var(--dsw-alias-label-secondary);white-space:normal;word-break:break-word}
      .dsh-adv-recent-entry{padding:4px 0;color:var(--dsw-alias-label-secondary)}
      .dsh-adv-recent-entry summary{cursor:pointer;user-select:none;padding:8px 0}
      .dsh-adv-recent-record>.dsh-adv-entry-actions{padding-left:12px}
      .dsh-adv-recent-meta{padding:4px 0 0 12px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.5}
      .dsh-adv-recent-body{padding:4px 0 4px 12px;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:1.5;white-space:pre-wrap;word-break:break-word}
      .dsh-adv-requirements-list{padding:4px 0}
      .dsh-adv-row-main{display:flex;flex-direction:column;min-width:0;flex:1}
      .dsh-adv-row-top{display:flex;align-items:center;gap:8px;min-width:0}
      .dsh-adv-row-name{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .dsh-adv-row[aria-current=true] .dsh-adv-row-name{font-weight:600}
      .dsh-adv-badge{display:inline-flex;align-items:center;min-height:24px;font-size:12px;line-height:1.4;padding:0 8px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);flex:none}
      .dsh-adv-badge[data-warn=true]{border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 55%,var(--dsw-alias-label-primary));color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 50%,var(--dsw-alias-label-primary))}
      .dsh-adv-badge-gap{margin-left:8px}
      .dsh-adv-badge-end{margin-left:auto}

      .dsh-adv-tool{margin:4px 0;border-radius:var(--dsw-radius-md);border:1px solid var(--dsw-alias-border-l1);border-left:2px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-module-platform);font-size:13px;line-height:1.5}
      .dsh-adv-tool[data-state=running]{border-left-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 55%,var(--dsw-alias-label-primary))}
      .dsh-adv-tool[data-state=blocker],.dsh-adv-tool[data-state=unavailable]{border-left-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 55%,var(--dsw-alias-label-primary))}
      .dsh-adv-tool[data-state=major],.dsh-adv-tool[data-state=minor]{border-left-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 55%,var(--dsw-alias-label-primary))}
      .dsh-adv-tool[data-state=none]{border-left-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 55%,var(--dsw-alias-label-primary))}
      .dsh-adv-tool-head{display:flex;align-items:center;gap:8px;width:100%;border:0;background:transparent;color:inherit;text-align:left;padding:8px 12px;font:inherit;font-size:13px;line-height:1.5;cursor:pointer;border-radius:var(--dsw-radius-md)}
      .dsh-adv-tool-head:hover{background:var(--dsw-alias-interactive-bg-hover)}
      .dsh-adv-tool-head:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:-2px}
      .dsh-adv-tool-title{font-weight:600;color:var(--dsw-alias-label-primary);flex:none}
      .dsh-adv-tool-badge{display:inline-flex;align-items:center;min-height:24px;padding:0 8px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.4;font-weight:600;flex:none;white-space:nowrap}
      .dsh-adv-tool[data-state=running] .dsh-adv-tool-badge{color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 55%,var(--dsw-alias-label-primary));border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 55%,var(--dsw-alias-label-primary))}
      .dsh-adv-tool[data-state=blocker] .dsh-adv-tool-badge,.dsh-adv-tool[data-state=unavailable] .dsh-adv-tool-badge{color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 55%,var(--dsw-alias-label-primary));border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 55%,var(--dsw-alias-label-primary))}
      .dsh-adv-tool[data-state=major] .dsh-adv-tool-badge,.dsh-adv-tool[data-state=minor] .dsh-adv-tool-badge{color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 55%,var(--dsw-alias-label-primary));border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 55%,var(--dsw-alias-label-primary))}
      .dsh-adv-tool[data-state=none] .dsh-adv-tool-badge{color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 55%,var(--dsw-alias-label-primary));border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 55%,var(--dsw-alias-label-primary))}
      .dsh-adv-tool[data-state=running] .dsh-adv-tool-head>.dsh-adv-spinner{color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 55%,var(--dsw-alias-label-primary))}
      .dsh-adv-tool-meta{font-size:12px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;min-width:0}
      .dsh-adv-tool-chev{flex:none;transition:transform .12s}
      .dsh-adv-tool-loading{padding:0 12px 12px;display:flex;flex-direction:column;gap:8px}
      .dsh-adv-tool-loading-text{font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary)}
      .dsh-adv-tool-skeleton{display:flex;flex-direction:column;gap:8px}
      .dsh-adv-tool-skeleton-line{display:block;height:8px;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-label-tertiary) 14%,transparent)}
      .dsh-adv-tool-skeleton-line[data-width=medium]{width:76%}
      .dsh-adv-tool-skeleton-line[data-width=short]{width:52%}
      .dsh-adv-tool-body{padding:8px 12px 12px;border-top:1px solid var(--dsw-alias-border-l1);display:flex;flex-direction:column;gap:8px}
      .dsh-adv-tool-sec{font-size:12px;font-weight:600;line-height:1.5;color:var(--dsw-alias-label-secondary);margin-bottom:4px}
      .dsh-adv-tool-pre{margin:0;white-space:pre-wrap;word-break:break-word;font-size:13px;line-height:1.5;color:var(--dsw-alias-label-primary)}
      .dsh-adv-tool-usage{font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
      .dsh-adv-tool>.dsh-adv-tool-actions{padding:0 12px 12px}
      .dsh-adv-id{font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .dsh-adv-radio{position:relative;flex:none;width:16px;height:16px;box-sizing:border-box;border-radius:999px;border:1.5px solid var(--dsw-alias-label-tertiary);background:transparent}
      .dsh-adv-radio[data-checked=true]{border-color:var(--dsw-alias-state-business-primary)}
      .dsh-adv-radio[data-checked=true]::after{content:'';position:absolute;inset:2px;border-radius:999px;background:var(--dsw-alias-state-business-primary)}
      .dsh-adv-vision-mark{display:inline-flex;align-items:center;justify-content:center;flex:none;width:16px;height:16px;color:var(--dsw-alias-label-tertiary)}
      .dsh-adv-spend{font-size:12px;color:var(--dsw-alias-label-secondary);line-height:1.5}
      .dsh-adv-warn{font-size:12px;line-height:1.5;color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 55%,var(--dsw-alias-label-primary))}
      .dsh-adv-hint{font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary)}
      .dsh-adv-guidelines-area{width:100%;box-sizing:border-box;min-height:56px;max-height:104px;margin-top:4px;resize:vertical;border-radius:var(--dsw-radius-sm);border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base);color:inherit;padding:8px 12px;font:inherit;font-size:13px;line-height:1.5;outline:none}
      .dsh-adv-guidelines-area:focus-visible{border-color:var(--dsw-alias-state-business-primary);outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
      .dsh-adv-guidelines{display:flex;flex-direction:column;gap:8px}
      .dsh-adv-guidelines-foot{display:flex;justify-content:flex-end;gap:8px;margin-top:4px}
      .dsh-adv-chips{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:4px}
      .dsh-adv-chips-label{font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary)}
      .dsh-adv-chip[aria-pressed=true]{border-color:var(--dsw-alias-state-business-primary);color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 55%,var(--dsw-alias-label-primary));background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 10%,transparent);font-weight:600}
      .dsh-adv-efforts{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:4px 20px 12px 20px}
      .dsh-adv-efforts-lbl{font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary)}
      .dsh-adv-effort-btn[aria-pressed=true]{border-color:var(--dsw-alias-state-business-primary);color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 55%,var(--dsw-alias-label-primary));background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 12%,transparent);font-weight:600}

      .dsh-adv-scope{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary)}
      .dsh-adv-checklabel{display:inline-flex;align-items:center;gap:8px;min-height:32px;font-size:13px;line-height:1.5;cursor:pointer;color:var(--dsw-alias-label-primary);user-select:none}
      .dsh-adv-checkbox{position:relative;display:inline-flex;align-items:center;justify-content:center;flex:none;width:20px;height:20px}
      .dsh-adv-checkbox input{position:absolute;top:-6px;left:-6px;width:32px;height:32px;margin:0;opacity:0;cursor:pointer}
      .dsh-adv-checkbox input:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
      .dsh-adv-checkbox input:focus-visible+.dsh-adv-checkbox-mark{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
      .dsh-adv-checkbox-mark{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;width:16px;height:16px;border:1.5px solid var(--dsw-alias-label-tertiary);border-radius:calc(var(--dsw-radius-sm) / 2);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-on-color);font-size:12px;line-height:1;pointer-events:none}
      .dsh-adv-checkbox input:checked+.dsh-adv-checkbox-mark{border-color:var(--dsw-alias-state-business-primary);background:var(--dsw-alias-state-business-primary)}
      .dsh-adv-checkbox input:checked+.dsh-adv-checkbox-mark::after{content:'✓'}
      .dsh-adv-checkbox input:disabled+.dsh-adv-checkbox-mark{opacity:.5}

      .dsh-adv-foot{flex:none;display:flex;align-items:center;justify-content:flex-end;gap:8px;padding:12px 20px;border-top:1px solid var(--dsw-alias-border-l1)}

      .dsh-adv-chat{flex:1 1 0%;min-height:0;display:flex;flex-direction:column;gap:8px;padding:12px 20px 16px;overflow:hidden}
      .dsh-adv-chat>*{flex-shrink:0}
      .dsh-adv-chat-list{flex:1 1 0%;min-height:60px;max-height:none;display:flex;flex-direction:column;gap:8px;overflow-y:auto;overscroll-behavior:contain}
      .dsh-adv-chat-msg{padding:8px 12px;border-radius:var(--dsw-radius-md);font-size:13px;line-height:1.5;white-space:pre-wrap;word-break:break-word;max-width:92%}
      .dsh-adv-chat-msg[data-role=user]{align-self:flex-end;background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 12%,var(--dsw-alias-bg-base));color:var(--dsw-alias-label-primary)}
      .dsh-adv-chat-msg[data-role=assistant]{align-self:flex-start;background:var(--dsw-alias-bg-module-platform);border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-primary)}
      .dsh-adv-chat-role{font-size:12px;font-weight:600;line-height:1.5;color:var(--dsw-alias-label-secondary);margin-bottom:4px}
      .dsh-adv-chat-input{min-height:56px;max-height:120px;resize:none}
      .dsh-adv-chat-keyhint{margin-right:auto}
      .dsh-adv-chat-foot{display:flex;align-items:center;gap:8px;justify-content:flex-end;flex-wrap:wrap}
      .dsh-adv-notify{display:flex;flex-direction:column;gap:4px}
      .dsh-adv-switch-row{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
      .dsh-adv-switch-label{cursor:pointer;user-select:none;display:inline-flex;align-items:center;min-height:32px;font-size:13px;line-height:1.5;color:var(--dsw-alias-label-primary)}
      .dsh-adv-notify-status{font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary)}
      .dsh-adv-switch-row .dsh-adv-switch{margin-left:auto}
      /* v1.3.5 · UI-23: narrow screens (<=520px CSS viewport) — single-column mode cards, status bar wraps with mode first and the model name on its own ellipsized line */
      @media (max-width: 520px){
        .dsh-adv-overlay{padding:8px}
        .dsh-adv-dialog{width:min(600px,calc(100vw - 16px));height:min(94vh,760px);max-height:calc(100vh - 16px)}
        .dsh-adv-head{padding:12px 16px 8px}
        .dsh-adv-statusbar{flex-wrap:wrap;gap:8px 12px;padding:8px 16px}
        .dsh-adv-status-main{flex:1 1 0%;flex-wrap:wrap;white-space:normal;overflow:visible;row-gap:4px}
        .dsh-adv-status-meta{order:1;flex:0 1 auto;min-width:0;overflow:visible;text-overflow:clip}
        .dsh-adv-status-sep-meta{display:none}
        .dsh-adv-status-model{order:2;flex:1 1 100%;min-width:0;text-align:left}
        .dsh-adv-tabs{padding:4px 16px 0}
        .dsh-adv-tab{min-height:32px;padding:4px 12px}
        .dsh-adv-tab-reason{padding:4px 16px 8px}
        .dsh-adv-overview{padding:12px 16px 16px;gap:12px}
        .dsh-adv-mode-cards{grid-template-columns:minmax(0,1fr)}
        .dsh-adv-models-head{padding:8px 16px 0}
        .dsh-adv-search-wrap{padding:8px 16px 4px}
        .dsh-adv-group h3{padding:8px 16px 4px}
        .dsh-adv-row{padding:8px 16px}
        .dsh-adv-error{padding:8px 16px}
        .dsh-adv-foot{padding:8px 16px}
        .dsh-adv-chat{padding:8px 16px 12px}
      }
      /* v1.3.5 · UI-23: short viewports (<=560px height, e.g. 800x480 or zoomed windows) — tighten the fixed chrome so the single scrolling body keeps its room */
      @media (max-height: 560px){
        .dsh-adv-overlay{padding:8px}
        .dsh-adv-dialog{height:min(94vh,760px);max-height:calc(100vh - 16px)}
        .dsh-adv-head{padding:8px 16px 4px;gap:0}
        .dsh-adv-statusbar{padding:4px 16px}
        .dsh-adv-tabs{padding:4px 16px 0}
        .dsh-adv-tab{min-height:32px;padding:4px 12px}
        .dsh-adv-tab-reason{padding:4px 16px}
        .dsh-adv-overview{padding:12px 16px 12px;gap:12px}
        .dsh-adv-mode-card{padding:8px 12px}
        .dsh-adv-models-head{padding:8px 16px 0}
        .dsh-adv-search-wrap{padding:8px 16px 4px}
        .dsh-adv-group h3{padding:8px 16px 4px}
        .dsh-adv-row{padding:8px 16px}
        .dsh-adv-error{padding:8px 16px}
        .dsh-adv-foot{padding:8px 16px}
        .dsh-adv-chat{padding:8px 16px 8px}
      }
      @media (prefers-reduced-motion: reduce){.dsh-adv-pill,.dsh-adv-switch,.dsh-adv-switch-thumb,.dsh-adv-mode-card,.dsh-adv-tool-chev{transition:none}}
    `

    function AdvisorGlyph(props) {
      return h('svg', {
        viewBox: '0 0 16 16',
        width: 15,
        height: 15,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.4,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        ...props,
      },
      h('circle', { cx: 8, cy: 8, r: 5.75 }),
      h('circle', { cx: 8, cy: 8, r: 2.1, fill: 'currentColor', stroke: 'none' }))
    }

    function ChevronRight(props) {
      return h('svg', {
        viewBox: '0 0 16 16',
        width: 12,
        height: 12,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.7,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        ...props,
      }, h('path', { d: 'M6 3.5L10.5 8L6 12.5' }))
    }

    function RefreshGlyph(props) {
      return h('svg', {
        viewBox: '0 0 16 16',
        width: 15,
        height: 15,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.5,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        ...props,
      },
      h('path', { d: 'M13.5 8a5.5 5.5 0 1 1-1.61-3.89' }),
      h('path', { d: 'M13.5 2.6v2.9h-2.9' }))
    }

    function SearchGlyph(props) {
      return h('svg', {
        viewBox: '0 0 16 16',
        width: 15,
        height: 15,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.5,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        ...props,
      },
      h('circle', { cx: 7, cy: 7, r: 4.5 }),
      h('path', { d: 'M10.5 10.5L14 14' }))
    }

    function VisionGlyph(props) {
      return h('svg', {
        viewBox: '0 0 16 16',
        width: 15,
        height: 15,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.4,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        ...props,
      },
      h('path', { d: 'M1.5 8s2.4-4.2 6.5-4.2S14.5 8 14.5 8 12.1 12.2 8 12.2 1.5 8 1.5 8z' }),
      h('circle', { cx: 8, cy: 8, r: 2.1 }))
    }

    /** UI-17: the off-state glyph is a plain power symbol, not the active ring. */
    function PowerGlyph(props) {
      return h('svg', {
        viewBox: '0 0 16 16',
        width: 15,
        height: 15,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.5,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        ...props,
      },
      h('path', { d: 'M8 2.2v5.4' }),
      h('path', { d: 'M4.9 4.4a5.1 5.1 0 1 0 6.2 0' }))
    }

    /** UI-17 / UI-19: a rotating ring replaces the pulsing dot for running states. */
    function SpinnerGlyph(props) {
      return h('svg', {
        viewBox: '0 0 16 16',
        width: 14,
        height: 14,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        className: 'dsh-adv-spinner',
        'aria-hidden': true,
        ...props,
      },
      h('circle', { cx: 8, cy: 8, r: 5.6, opacity: .28 }),
      h('path', { d: 'M8 2.4a5.6 5.6 0 0 1 5.6 5.6' }))
    }

    /** UI-18: "review now" is a play-in-ring action, never a second status pill. */
    function ReviewNowGlyph(props) {
      return h('svg', {
        viewBox: '0 0 16 16',
        width: 15,
        height: 15,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.5,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        ...props,
      },
      h('circle', { cx: 8, cy: 8, r: 5.75 }),
      h('path', { d: 'M6.8 5.6L10.2 8l-3.4 2.4z', fill: 'currentColor', stroke: 'none' }))
    }

    /** UI-19 settled-state glyphs: success check, error alert, neutral minus, advice spark. */
    function SuccessGlyph(props) {
      return h('svg', {
        viewBox: '0 0 16 16',
        width: 15,
        height: 15,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.5,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        ...props,
      },
      h('circle', { cx: 8, cy: 8, r: 5.75 }),
      h('path', { d: 'M5.2 8.3l1.9 1.9 3.7-4' }))
    }

    function AlertGlyph(props) {
      return h('svg', {
        viewBox: '0 0 16 16',
        width: 15,
        height: 15,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.5,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        ...props,
      },
      h('circle', { cx: 8, cy: 8, r: 5.75 }),
      h('path', { d: 'M8 4.8v3.9' }),
      h('circle', { cx: 8, cy: 11.1, r: .7, fill: 'currentColor', stroke: 'none' }))
    }

    function NeutralGlyph(props) {
      return h('svg', {
        viewBox: '0 0 16 16',
        width: 15,
        height: 15,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.5,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        ...props,
      },
      h('circle', { cx: 8, cy: 8, r: 5.75 }),
      h('path', { d: 'M5.3 8h5.4' }))
    }

    function SparkGlyph(props) {
      return h('svg', {
        viewBox: '0 0 16 16',
        width: 15,
        height: 15,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.5,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        ...props,
      },
      h('path', { d: 'M8 2.5C8.6 5.2 10.3 6.9 13 7.5C10.3 8.1 8.6 9.8 8 12.5C7.4 9.8 5.7 8.1 3 7.5C5.7 6.9 7.4 5.2 8 2.5Z' }))
    }

    function formatContext(ctxWin) {
      if (typeof ctxWin !== 'number' || !Number.isFinite(ctxWin) || ctxWin <= 0) return undefined
      if (ctxWin >= 1_000_000) return `${Math.round(ctxWin / 100_000) / 10}M`
      return `${Math.round(ctxWin / 1000)}K`
    }

    /**
     * UI-12: one localized label for every reasoning-effort surface (model
     * effort buttons, pill label & title, composer model-menu value). The raw
     * routing value is still what gets submitted; unknown values fall back
     * unchanged so a future Host effort is never hidden.
     */
    function formatEffort(effort) {
      if (typeof effort !== 'string' || effort.length === 0) return copy.effortDefault
      const names = copy.effortNames
      if (names !== undefined && Object.prototype.hasOwnProperty.call(names, effort)) return names[effort]
      return effort
    }

    /** NEXT-14: compact USD formatting matching the Host's pricing module. */
    function formatUsd(usd) {
      if (typeof usd !== 'number' || !Number.isFinite(usd) || usd <= 0) return '$0.00'
      if (usd < 0.0001) return '<$0.0001'
      if (usd < 0.001) return `$${usd.toFixed(5).replace(/0+$/, '')}`
      if (usd < 0.01) return `$${usd.toFixed(4)}`
      if (usd < 1) return `$${usd.toFixed(3)}`
      return `$${usd.toFixed(2)}`
    }

    /** One compact, localized line of this task's advisor spend. */
    function formatSpend(usage) {
      if (usage === undefined || typeof usage.calls !== 'number' || usage.calls === 0) return undefined
      const scaled = (value) => {
        if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return '0'
        return value >= 1000 ? `${(value / 1000).toFixed(1)}k` : String(Math.round(value))
      }
      const cached = usage.input > 0 && typeof usage.cached === 'number' && usage.cached > 0
        ? ` (${Math.min(100, Math.round((usage.cached / usage.input) * 100))}% ${copy.spendCached})`
        : ''
      const elapsed = typeof usage.durationMs === 'number' && usage.durationMs > 0
        ? ` · ${copy.spendElapsed} ${(usage.durationMs / 1000).toFixed(1)}s`
        : ''
      // NEXT-14: estimated cost appears only when at least one call was priced.
      const cost = typeof usage.costUsd === 'number' && Number.isFinite(usage.costUsd) && ((usage.pricedCalls ?? 0) > 0 || usage.costUsd > 0)
        ? ` · ~${formatUsd(usage.costUsd)}${(usage.unpricedCalls ?? 0) > 0 ? '*' : ''}`
        : ''
      return `${usage.calls} ${copy.spendCalls} · ${copy.spendInput} ${scaled(usage.input)}${cached} · ${copy.spendOutput} ${scaled(usage.output)}${elapsed}${cost}`
    }

    /** UI-20: grow the follow-up box with its content, clamped to two–five lines. */
    function fitChatTextarea(el) {
      if (!el || !el.style || typeof el.scrollHeight !== 'number') return
      // 56px = two lines including padding; 120px = five lines (see .dsh-adv-chat-input).
      el.style.height = 'auto'
      el.style.height = `${Math.max(56, Math.min(120, el.scrollHeight))}px`
    }

    /** Format streaming phase + progress for both the dock and the in-flight card. */
    function formatLiveProgress(live) {
      if (live === undefined || live === null) return undefined
      if (live.phase === 'thinking') {
        // The phase name alone is progress: a reasoning model can think for a
        // long time before its first character of visible output.
        return typeof live.reasoning === 'number' && live.reasoning > 0
          ? `${copy.thinking} ${live.reasoning}${copy.progressSuffix}`
          : copy.thinking
      }
      if (typeof live.progress === 'number' && live.progress > 0) {
        const prefix = typeof live.reasoning === 'number' && live.reasoning > 0 ? `${copy.writing} ` : ''
        return `${prefix}${live.progress}${copy.progressSuffix}`
      }
      return undefined
    }

    /** The dock/pill label for one running review kind. */
    function waitingLabel(kind) {
      if (kind === 'periodic') return copy.periodicWaiting
      if (kind === 'stuck') return copy.stuckWaiting
      if (kind === 'final') return copy.finalWaiting
      if (kind === 'plan') return copy.planWaiting
      if (kind === 'risk') return copy.riskWaiting
      if (kind === 'manual') return copy.manualWaiting
      if (kind === 'compaction') return copy.compactionWaiting
      return copy.waiting
    }

    /** The quiet-banner label for one settled review kind. */
    function noConcernsLabel(kind) {
      if (kind === 'manual') return copy.noConcernsManual
      if (kind === 'plan') return copy.noConcernsPlan
      if (kind === 'risk') return copy.noConcernsRisk
      if (kind === 'compaction') return copy.compactionNoConcerns
      return copy.noConcerns
    }

    /** The configured single-call timeout, rendered for the "up to N" hint. */
    function formatTimeout(seconds) {
      const total = typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0
        ? Math.round(seconds)
        : 300
      // Whole minutes read better; an unusual configured value stays in seconds
      // instead of being rounded into a promise the runtime does not keep.
      return total >= 60 && total % 60 === 0
        ? copy.durationMinutes(total / 60)
        : copy.durationSeconds(total)
    }

    async function fetchState(sessionId, refresh = false, withProviders = true) {
      const params = new URLSearchParams()
      if (typeof sessionId === 'string' && sessionId.length > 0) params.set('sessionId', sessionId)
      if (refresh) params.set('refresh', '1')
      // The periodic poll does not need the model directory: rebuilding it costs
      // one resolveModelInfo per model, and the UI already holds the last copy.
      if (!withProviders) params.set('providers', '0')
      const qs = params.toString()
      const response = await fetch(`/api/advisor-mode/state${qs ? `?${qs}` : ''}`, {
        cache: 'no-store',
        credentials: 'same-origin',
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      return response.json()
    }

    async function postSelect(payload) {
      const response = await fetch('/api/advisor-mode/select', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.error ?? `HTTP ${response.status}`)
      return data
    }

    function createStore(ctx) {
      const bySession = new Map()
      const inflight = new Map()
      const listeners = new Set()
      let dialogSessionId
      let dialogOpen = false
      let dialogReturnFocus = null
      let styleInjected = false
      // Dismissal is per session: two conversations can run side by side, and
      // closing one banner must not hide the other's.
      const dismissedNoConcernsAt = new Map()
      const dialogHosts = []
      // v0.10.0: dialog tab state lives in the store (shared across hosts and
      // usable from tests through the store seam).
      let dialogTab = 'settings'
      // v1.3.0: the settings tab has two views — the slim overview and the
      // dedicated model picker. Navigation lives next to dialogTab so opening
      // the dialog, switching tabs and tests all share one source of truth.
      let dialogView = 'overview'
      let dialogChatRound
      let dialogChatPrefill = ''

      // NEXT-17: background system notifications. Preference is persisted in
      // localStorage; permission is requested only from a click handler.
      const NOTIFY_KEY = 'dsh-advisor-mode:notifications'
      const notificationSupported = () => typeof Notification === 'function'
      const readNotifyPreference = () => {
        try {
          if (typeof localStorage === 'undefined' || typeof localStorage.getItem !== 'function') return true
          const raw = localStorage.getItem(NOTIFY_KEY)
          if (raw === '0') return false
          if (raw === '1') return true
        } catch {}
        return true
      }
      let notificationsEnabled = readNotifyPreference()
      let notificationPermission = notificationSupported() ? Notification.permission : 'unsupported'
      const NOTIFY_DEDUPE_LIMIT = 200
      const notifiedKeys = new Map()
      const pendingTimers = new Set()

      function notificationSettings() {
        return { enabled: notificationsEnabled, permission: notificationSupported() ? (typeof Notification.permission === 'string' ? Notification.permission : notificationPermission) : 'unsupported' }
      }

      /** NEXT-17: send at most one system notification per live status event. */
      function maybeNotify(sessionId, live) {
        if (notificationsEnabled !== true) return
        if (typeof document === 'undefined' || document.hidden !== true) return
        if (!notificationSupported()) return
        if (Notification.permission !== 'granted') return
        if (live === undefined || live === null || typeof live !== 'object') return
        const updatedAt = typeof live.updatedAt === 'number' ? live.updatedAt : Date.now()
        // An SSE connect replays the current status: never notify for stale events.
        if (Date.now() - updatedAt > 30_000) return
        let kind
        if (live.status === 'advice' && live.severity === 'blocker') kind = 'blocker'
        else if (live.status === 'unavailable' && live.breakerTripped === true) kind = 'breaker'
        else if (live.status === 'unavailable' && live.timedOut === true) kind = 'timeout'
        if (kind === undefined) return
        const key = `${sessionId}:${kind}:${updatedAt}:${live.round ?? 0}:${live.severity ?? ''}`
        if (notifiedKeys.has(key)) return
        notifiedKeys.set(key, updatedAt)
        while (notifiedKeys.size > NOTIFY_DEDUPE_LIMIT) {
          const oldest = notifiedKeys.keys().next().value
          if (oldest === undefined) break
          notifiedKeys.delete(oldest)
        }
        const route = live.provider && live.model ? `${live.provider} / ${live.model}` : (live.model ?? '')
        const summary = typeof live.summary === 'string' ? live.summary : ''
        const title = kind === 'blocker' ? copy.notifyTitleBlocker : kind === 'breaker' ? copy.notifyTitleBreaker : copy.notifyTitleTimeout
        const body = kind === 'blocker'
          ? copy.notifyBodyBlocker(route, summary)
          : kind === 'breaker'
            ? copy.notifyBodyBreaker(route)
            : copy.notifyBodyTimeout(route, formatTimeout(bySession.get(sessionId)?.timeoutSeconds ?? live.timeoutSeconds))
        try {
          const notification = new Notification(title, { body, tag: `dsh-advisor-${sessionId}-${kind}` })
          notification.onclick = () => {
            try {
              window.focus?.()
              notification.close?.()
            } catch {}
          }
        } catch {}
      }

      /**
       * NEXT-17: enable/disable background notifications. Permission is only
       * ever requested here, i.e. from an explicit user click.
       */
      async function setNotificationsEnabled(enabled) {
        if (!enabled) {
          notificationsEnabled = false
          try { localStorage?.setItem?.(NOTIFY_KEY, '0') } catch {}
          emit()
          return notificationSettings()
        }
        if (!notificationSupported()) {
          notificationsEnabled = false
          emit()
          return notificationSettings()
        }
        if (Notification.permission === 'default' && typeof Notification.requestPermission === 'function') {
          try {
            const result = await Notification.requestPermission()
            notificationPermission = typeof result === 'string' ? result : Notification.permission
          } catch {
            notificationPermission = Notification.permission
          }
          emit()
        }
        notificationsEnabled = Notification.permission === 'granted' || notificationPermission === 'granted'
        try { localStorage?.setItem?.(NOTIFY_KEY, notificationsEnabled ? '1' : '0') } catch {}
        emit()
        return notificationSettings()
      }

      function emit() {
        for (const fn of listeners) {
          try { fn() } catch {}
        }
      }

      function ensureStyle() {
        if (styleInjected || typeof document === 'undefined') return
        styleInjected = true
        const tag = document.createElement('style')
        tag.setAttribute('data-dsh-advisor-mode', '')
        tag.textContent = css
        document.head.appendChild(tag)
        return () => {
          tag.remove()
          styleInjected = false
        }
      }

      function sessionSummary(sessionId) {
        if (typeof sessionId !== 'string' || sessionId.length === 0) return undefined
        try {
          return ctx.get?.('sessions')?.list?.getSnapshot?.()?.byId?.[sessionId]
        } catch {
          return undefined
        }
      }

      function isSubagentSession(sessionId) {
        if (typeof sessionId !== 'string' || sessionId.length === 0) return false
        try {
          const sessions = ctx.get?.('sessions')
          if (typeof sessions?.subagentAddress === 'function' && sessions.subagentAddress(sessionId) !== undefined) {
            return true
          }
        } catch {}
        return false
      }

      // NEXT-21: presets whose composition mounts the advisor runtime. The Host
      // reports them in /state; `advisor` stays the default for older Hosts and
      // before the first load settles.
      let knownAdvisorPresets = new Set(['advisor'])
      // v1.1.0 (DECOUPLE-5): Host-level cross-preset availability.
      let knownHostMounted = false
      let knownExcludedPresets = new Set(['chat'])
      let knownDefaultEnabled = false

      function rememberCapabilities(state) {
        if (state === undefined || state === null) return
        if (Array.isArray(state.advisorPresets) && state.advisorPresets.length > 0) {
          knownAdvisorPresets = new Set(state.advisorPresets.map(String))
        }
        if (typeof state.hostMounted === 'boolean') knownHostMounted = state.hostMounted
        if (Array.isArray(state.excludedPresets)) {
          knownExcludedPresets = new Set(state.excludedPresets.map(item => String(item).toLowerCase()))
        }
        if (typeof state.defaultEnabled === 'boolean') knownDefaultEnabled = state.defaultEnabled
      }

      function sessionStatus(sessionId) {
        const key = sessionId ?? '__global__'
        const fetched = bySession.get(key)
        const summary = sessionSummary(sessionId)
        const subagent = isSubagentSession(sessionId) || fetched?.isSubagent === true
        const reactivePreset = summary?.projectionValues?.agentPreset
        const presetMatches = fetched !== undefined
          && (typeof reactivePreset !== 'string' || fetched.preset === undefined || fetched.preset === reactivePreset)
        // v1.1.0: Host-level mode serves every preset unless excluded.
        const hostMode = knownHostMounted === true || (fetched !== undefined && typeof fetched.hostMounted === 'boolean' ? fetched.hostMounted : false)
        let available
        let enabled
        let active
        if (hostMode) {
          const presetExcluded = typeof reactivePreset === 'string' && knownExcludedPresets.has(reactivePreset.toLowerCase())
          available = !subagent && !presetExcluded
          if (presetMatches && typeof fetched.available === 'boolean' && typeof fetched.enabled === 'boolean') {
            available = !subagent && fetched.available === true
            enabled = available && fetched.enabled === true
          } else if (typeof reactivePreset === 'string') {
            // Before this session's fetch settles: only the legacy advisor
            // preset is on by default; other presets start off.
            enabled = available && reactivePreset === 'advisor'
          } else {
            enabled = available && (fetched?.enabled === true || (fetched?.enabled === undefined && knownDefaultEnabled === true))
          }
          active = available
        } else {
          active = !subagent && (
            typeof reactivePreset === 'string'
              ? (fetched !== undefined && fetched.preset === reactivePreset && typeof fetched.active === 'boolean'
                  ? fetched.active
                  : knownAdvisorPresets.has(reactivePreset))
              : (fetched?.active ?? false)
          )
          available = active
          enabled = active && (typeof fetched?.enabled === 'boolean' ? fetched.enabled : true)
        }
        const isBlank = typeof summary?.blank === 'boolean'
          ? summary.blank
          : (fetched?.isBlank ?? true)
        return {
          ...(fetched ?? {}),
          active,
          available,
          enabled,
          hostMounted: hostMode,
          isBlank,
          isSubagent: subagent,
          ready: fetched !== undefined,
        }
      }

      const eventSources = new Map()

      /**
       * One poll timer per session, shared by every component that needs the
       * status. A long conversation renders a status pill, a dialog host, a
       * dock and one card per past consultation; letting each own an interval
       * used to multiply the same request a dozen times over.
       */
      const pollers = new Map()

      function pollInterval(entry) {
        // While the SSE stream is connected the server pushes state changes, so
        // the poll is only a slow reconciliation fallback; a dropped stream
        // falls back to the normal cadence instead of staying slow.
        const stream = eventSources.get(entry.key)
        if (stream?.connected === true) return 15_000
        return entry.fast > 0 ? 2_000 : 12_000
      }

      function schedulePoll(entry) {
        if (typeof window === 'undefined') return
        const interval = pollInterval(entry)
        if (entry.timer !== undefined && entry.interval === interval) return
        if (entry.timer !== undefined) window.clearInterval(entry.timer)
        entry.interval = interval
        entry.timer = window.setInterval(() => {
          if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
          void load(entry.sessionId, false, false).catch(() => {})
        }, interval)
      }

      function stopPoll(entry) {
        if (entry.timer !== undefined && typeof window !== 'undefined') {
          window.clearInterval(entry.timer)
        }
        entry.timer = undefined
      }

      function retainPoll(sessionId, fast = false) {
        const key = sessionId ?? '__global__'
        let entry = pollers.get(key)
        if (entry === undefined) {
          entry = { key, sessionId, refs: 0, fast: 0, timer: undefined, interval: 0 }
          pollers.set(key, entry)
        }
        entry.refs += 1
        if (fast === true) entry.fast += 1
        schedulePoll(entry)
        return () => {
          entry.refs -= 1
          if (fast === true) entry.fast = Math.max(0, entry.fast - 1)
          if (entry.refs <= 0) {
            stopPoll(entry)
            pollers.delete(key)
            return
          }
          schedulePoll(entry)
        }
      }

      /** Re-evaluate the tick for a session whose SSE state just changed. */
      function refreshPoll(key) {
        const entry = pollers.get(key)
        if (entry !== undefined) schedulePoll(entry)
      }

      /** Sessions whose model directory has already been fetched once. */
      const fullLoaded = new Set()

      /** Fetch the model directory at most once per session; polls stay lite. */
      function ensureFullLoad(sessionId) {
        const key = sessionId ?? '__global__'
        if (fullLoaded.has(key)) return
        fullLoaded.add(key)
        load(sessionId, false, true).catch(() => {
          // A failed load stays retryable by the next mount.
          fullLoaded.delete(key)
        })
      }

      /**
       * Watch the session list for preset/blank changes, once per app rather than
       * once per component: the pill, the dialog host and the dock used to
       * subscribe separately and each react to the same change.
       */
      const watchedSessions = new Map()
      let stopListSubscription

      function currentWatchKey(sessionId) {
        try {
          const summary = ctx.get?.('sessions')?.list?.getSnapshot?.()?.byId?.[sessionId]
          return `${summary?.projectionValues?.agentPreset ?? ''}|${summary?.blank ?? ''}`
        } catch {
          return ''
        }
      }

      function retainSessionWatch(sessionId) {
        if (typeof sessionId !== 'string' || sessionId.length === 0) return () => {}
        let entry = watchedSessions.get(sessionId)
        if (entry === undefined) {
          entry = { refs: 0, lastKey: currentWatchKey(sessionId) }
          watchedSessions.set(sessionId, entry)
        }
        entry.refs += 1
        if (stopListSubscription === undefined) {
          try {
            const sessions = ctx.get?.('sessions')
            if (sessions?.list?.subscribe) {
              stopListSubscription = sessions.list.subscribe(() => {
                for (const [sid, watch] of watchedSessions) {
                  const nextKey = currentWatchKey(sid)
                  if (nextKey === watch.lastKey) continue
                  watch.lastKey = nextKey
                  emit()
                  void load(sid, false, false).catch(() => {})
                }
              })
            }
          } catch {}
        }
        return () => {
          entry.refs -= 1
          if (entry.refs > 0) return
          watchedSessions.delete(sessionId)
          if (watchedSessions.size === 0 && stopListSubscription !== undefined) {
            try { stopListSubscription() } catch {}
            stopListSubscription = undefined
          }
        }
      }

      // Returning to the tab is when a stale widget becomes visible again:
      // reconcile immediately instead of waiting for the next tick.
      let stopVisibility
      if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        const onVisibility = () => {
          if (document.visibilityState !== 'visible') return
          for (const entry of pollers.values()) {
            void load(entry.sessionId, false, false).catch(() => {})
          }
        }
        document.addEventListener('visibilitychange', onVisibility)
        stopVisibility = () => document.removeEventListener('visibilitychange', onVisibility)
      }

      let stopLocaleSubscription
      let activeLocaleTag = browserZh ? 'zh' : 'en'

      /** Adopt DSH's active UI locale and re-render every widget when it switches. */
      function bindLocale(localeService) {
        if (localeService === undefined || localeService === null) return () => {}
        const applyLocale = () => {
          try {
            const snap = localeService.getLocale?.() ?? localeService.getSnapshot?.()
            const active = typeof snap === 'string' ? snap : snap?.active
            if (typeof active !== 'string' || active.length === 0) return
            activeLocaleTag = /^zh/i.test(active) ? 'zh' : 'en'
            const nextCopy = copies[activeLocaleTag]
            if (nextCopy !== copy) {
              copy = nextCopy
              emit()
            }
          } catch {}
        }
        applyLocale()
        if (stopLocaleSubscription !== undefined) {
          try { stopLocaleSubscription() } catch {}
          stopLocaleSubscription = undefined
        }
        if (typeof localeService.subscribe === 'function') {
          try {
            stopLocaleSubscription = localeService.subscribe(() => applyLocale())
          } catch {}
        }
        return () => {
          if (stopLocaleSubscription !== undefined) {
            try { stopLocaleSubscription() } catch {}
            stopLocaleSubscription = undefined
          }
        }
      }

      try {
        bindLocale(ctx.get?.('locale'))
      } catch {}

      /** Release every timer, stream and subscription this store owns. */
      function dispose() {
        stopVisibility?.()
        stopVisibility = undefined
        if (stopLocaleSubscription !== undefined) {
          try { stopLocaleSubscription() } catch {}
          stopLocaleSubscription = undefined
        }
        for (const entry of eventSources.values()) {
          try { entry.es.close() } catch {}
        }
        eventSources.clear()
        for (const entry of pollers.values()) stopPoll(entry)
        pollers.clear()
        if (stopListSubscription !== undefined) {
          try { stopListSubscription() } catch {}
          stopListSubscription = undefined
        }
        watchedSessions.clear()
      }

      function retainEvents(sessionId) {
        if (typeof EventSource === 'undefined' || typeof sessionId !== 'string' || sessionId.length === 0) {
          return () => {}
        }
        let entry = eventSources.get(sessionId)
        if (entry === undefined) {
          const es = new EventSource(`/api/advisor-mode/events?sessionId=${encodeURIComponent(sessionId)}`)
          entry = { refs: 0, es, connected: false }
          es.addEventListener('open', () => {
            entry.connected = true
            refreshPoll(sessionId)
          })
          es.addEventListener('error', () => {
            entry.connected = false
            refreshPoll(sessionId)
          })
          es.addEventListener('live', (event) => {
            try {
              const payload = JSON.parse(event.data)
              const prev = bySession.get(sessionId) ?? {}
              const live = payload.live === null ? undefined : payload.live
              // NEXT-20: the running status carries whether the call that is
              // actually answering is restricted, which may differ from the
              // selected route after a fallback switch.
              // Derive the in-flight restriction from the latest live status on
              // every event so a trusted call after a restricted fallback clears
              // the badge (the runner omits `restricted` when false).
              const merged = {
                ...prev,
                live,
                liveRestricted: live !== undefined && live.restricted === true,
              }
              bySession.set(sessionId, merged)
              maybeNotify(sessionId, live)
              emit()
            } catch {}
          })
          es.addEventListener('usage', (event) => {
            try {
              const payload = JSON.parse(event.data)
              const prev = bySession.get(sessionId) ?? {}
              bySession.set(sessionId, {
                ...prev,
                ...(payload.usage === undefined ? {} : { usage: payload.usage }),
                ...(payload.spend === undefined ? {} : { spend: payload.spend }),
              })
              emit()
            } catch {}
          })
          es.addEventListener('reviews', (event) => {
            try {
              const payload = JSON.parse(event.data)
              const prev = bySession.get(sessionId) ?? {}
              bySession.set(sessionId, {
                ...prev,
                ...(payload.reviews === undefined ? {} : { reviews: payload.reviews }),
              })
              emit()
            } catch {}
          })
          es.addEventListener('requirements', (event) => {
            try {
              const payload = JSON.parse(event.data)
              const prev = bySession.get(sessionId) ?? {}
              bySession.set(sessionId, {
                ...prev,
                ...(payload.requirements === undefined ? {} : { requirements: payload.requirements }),
              })
              emit()
            } catch {}
          })
          es.addEventListener('budget', (event) => {
            try {
              const payload = JSON.parse(event.data)
              const prev = bySession.get(sessionId) ?? {}
              bySession.set(sessionId, {
                ...prev,
                ...(payload.budget === undefined ? {} : { budget: payload.budget }),
                ...(payload.budget?.paused === true ? { budgetPaused: true } : {}),
              })
              emit()
            } catch {}
          })
          es.addEventListener('interval', (event) => {
            try {
              const payload = JSON.parse(event.data)
              const prev = bySession.get(sessionId) ?? {}
              bySession.set(sessionId, {
                ...prev,
                ...(payload.interval === undefined ? {} : { interval: payload.interval }),
              })
              emit()
            } catch {}
          })
          es.addEventListener('config', () => {
            void load(sessionId, false, false).catch(() => {})
          })
          eventSources.set(sessionId, entry)
          refreshPoll(sessionId)
        }
        entry.refs += 1
        return () => {
          entry.refs -= 1
          if (entry.refs <= 0) {
            try { entry.es.close() } catch {}
            eventSources.delete(sessionId)
            refreshPoll(sessionId)
          }
        }
      }

      // Bumped by local user actions (feedback, requirements edit) so a poll
      // or in-flight load that started before the action cannot overwrite the
      // newer local state with a stale response.
      const localMutationAt = new Map()

      async function load(sessionId, refresh = false, withProviders = true) {
        const key = sessionId ?? '__global__'
        const inflightKey = `${key}\u0000${withProviders ? 'full' : 'lite'}`
        if (!refresh && inflight.has(inflightKey)) return inflight.get(inflightKey)
        const mutationAtStart = localMutationAt.get(key) ?? 0
        const promise = fetchState(sessionId, refresh, withProviders)
          .then((next) => {
            const prev = bySession.get(key)
            const locallyMutated = (localMutationAt.get(key) ?? 0) !== mutationAtStart
            // The lite poll omits the (expensive) model directory; keep the last
            // full copy so display names do not flicker away every tick.
            const merged = withProviders || prev === undefined
              ? next
              : {
                  ...prev,
                  ...next,
                  // A response omits a field when it is now absent; the merge
                  // must not resurrect the previous value.
                  live: next.live,
                  liveRestricted: next.live !== undefined && next.live.restricted === true,
                  usage: next.usage,
                  spend: next.spend,
                  reviews: next.reviews,
                  selection: next.selection,
                  globalSelection: next.globalSelection,
                  selectionScope: next.selectionScope,
                  hasSessionOverride: next.hasSessionOverride,
                  intervention: next.intervention,
                  reviewEverySteps: next.reviewEverySteps,
                  reviewGuidelines: next.reviewGuidelines,
                  reviewGuidelinesDisabled: next.reviewGuidelinesDisabled,
                  reviewGuidelinesScope: next.reviewGuidelinesScope,
                  mainModel: next.mainModel,
                  mainProvider: next.mainProvider,
                  budget: next.budget,
                  budgetPaused: next.budgetPaused,
                  maxTaskTokens: next.maxTaskTokens,
                  maxTaskCostUsd: next.maxTaskCostUsd,
                  adaptiveInterval: next.adaptiveInterval,
                  interval: next.interval ?? prev.interval,
                  requirements: next.requirements,
                  active: next.active ?? prev.active,
                  available: next.available ?? prev.available,
                  enabled: next.enabled ?? prev.enabled,
                  enabledScope: next.enabledScope ?? prev.enabledScope,
                  hostMounted: next.hostMounted ?? prev.hostMounted,
                  defaultEnabled: next.defaultEnabled ?? prev.defaultEnabled,
                  globalEnabled: next.globalEnabled ?? prev.globalEnabled,
                  excludedPresets: next.excludedPresets ?? prev.excludedPresets,
                  restricted: next.restricted,
                  preset: next.preset ?? prev.preset,
                  advisorPresets: next.advisorPresets ?? prev.advisorPresets,
                  providers: prev.providers,
                }
            // A local stance / requirement edit happened while this GET was in
            // flight: keep the fresher local fields instead of the stale ones.
            if (locallyMutated && prev !== undefined) {
              if (prev.reviews !== undefined) merged.reviews = prev.reviews
              if (prev.requirements !== undefined) merged.requirements = prev.requirements
            }
            // Side-conversation state is not part of the state route payload:
            // keep the locally held dialogue across full and lite loads.
            if (prev !== undefined) {
              if (prev.chatMessages !== undefined) merged.chatMessages = prev.chatMessages
              if (prev.chatBusy !== undefined) merged.chatBusy = prev.chatBusy
            }
            if (Array.isArray(next.advisorPresets) && next.advisorPresets.length > 0) {
              knownAdvisorPresets = new Set(next.advisorPresets.map(String))
            }
            rememberCapabilities(next)
            bySession.set(key, merged)
            emit()
            return merged
          })
          .finally(() => {
            if (inflight.get(inflightKey) === promise) inflight.delete(inflightKey)
          })
        inflight.set(inflightKey, promise)
        return promise
      }

      /**
       * v1.1.0: one-click enable/disable for the current conversation.
       * Always writes `scope: 'session'` when a session id exists (even on a
       * blank conversation, where the primary toggle is per-chat), so the
       * global default for new chats is only changed through the explicit
       * "default for new chats" checkbox. `syncAllAgents` runs server-side.
       */
      async function setEnabled(sessionId, enabled) {
        const scope = typeof sessionId === 'string' && sessionId.length > 0 ? 'session' : 'global'
        return update(sessionId, { enabled: enabled === true, scope })
      }

      /** v1.1.0: change the global default for new chats explicitly. */
      async function setDefaultEnabled(sessionId, enabled) {
        return update(sessionId, { enabled: enabled === true, scope: 'global' })
      }

      async function update(sessionId, payload) {
        const res = await postSelect({ ...payload, ...(sessionId ? { sessionId } : {}) })
        const key = sessionId ?? '__global__'
        const prev = bySession.get(key)
        if (prev !== undefined) {
          bySession.set(key, {
            ...prev,
            selection: res.selection,
            selectionScope: res.selectionScope,
            hasSessionOverride: res.hasSessionOverride,
            globalSelection: res.globalSelection,
            intervention: res.intervention,
            reviewEverySteps: res.reviewEverySteps,
            reviewGuidelines: res.reviewGuidelines,
            reviewGuidelinesDisabled: res.reviewGuidelinesDisabled,
            reviewGuidelinesScope: res.reviewGuidelinesScope,
            restricted: res.restricted,
            liveRestricted: false,
            ...(typeof res.hostMounted === 'boolean' ? { hostMounted: res.hostMounted } : {}),
            ...(typeof res.available === 'boolean' ? { available: res.available } : {}),
            ...(typeof res.enabled === 'boolean' ? { enabled: res.enabled } : {}),
            ...(res.enabledScope === undefined ? {} : { enabledScope: res.enabledScope }),
            ...(typeof res.defaultEnabled === 'boolean' ? { defaultEnabled: res.defaultEnabled } : {}),
            ...(Array.isArray(res.excludedPresets) ? { excludedPresets: res.excludedPresets } : {}),
            ...(typeof res.globalEnabled === 'boolean' ? { globalEnabled: res.globalEnabled } : {}),
          })
          rememberCapabilities(res)
        }
        emit()
        await load(sessionId, false, false).catch(() => {})
        return res
      }

      /** FEAT-1: ask the runtime to abort the running review. */
      async function cancelReview(sessionId) {
        const response = await fetch('/api/advisor-mode/cancel', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ...(sessionId ? { sessionId } : {}) }),
        })
        const payload = await response.json().catch(() => ({}))
        await load(sessionId, false, false).catch(() => {})
        if (!response.ok) throw new Error(payload.error ?? `HTTP ${response.status}`)
        return payload
      }

      /** NEXT-3: replace the anchored requirements list from the settings panel. */
      async function updateRequirements(sessionId, items) {
        const mutationKey = sessionId ?? '__global__'
        localMutationAt.set(mutationKey, (localMutationAt.get(mutationKey) ?? 0) + 1)
        const response = await fetch('/api/advisor-mode/requirements', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ...(sessionId ? { sessionId } : {}), items }),
        })
        const payload = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(payload.error ?? `HTTP ${response.status}`)
        const key = sessionId ?? '__global__'
        const prev = bySession.get(key)
        if (prev !== undefined && payload.requirements !== undefined) {
          bySession.set(key, { ...prev, requirements: payload.requirements })
        }
        emit()
        return payload
      }

      /** FEAT-1: ask the runtime for a review right now. */
      async function triggerReview(sessionId) {
        const response = await fetch('/api/advisor-mode/review', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ...(sessionId ? { sessionId } : {}) }),
        })
        const payload = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(payload.error ?? `HTTP ${response.status}`)
        await load(sessionId, false, false).catch(() => {})
        return payload
      }

      function openDialog(sessionId, triggerEl = null, options = {}) {
        dialogSessionId = sessionId
        dialogOpen = true
        dialogReturnFocus = triggerEl
        dialogTab = options.tab === 'chat' ? 'chat' : 'settings'
        dialogView = 'overview'
        dialogChatRound = typeof options.round === 'number' ? options.round : undefined
        dialogChatPrefill = typeof options.prefill === 'string' ? options.prefill : ''
        if (typeof sessionId === 'string' && sessionId.length > 0) chatSeq.set(sessionId, (chatSeq.get(sessionId) ?? 0) + 1)
        if (dialogTab === 'chat' && typeof sessionId === 'string' && sessionId.length > 0) {
          void loadSideChat(sessionId).catch(() => {})
        }
        void load(sessionId, false).catch(() => {})
        emit()
      }

      function closeDialog() {
        dialogOpen = false
        dialogChatRound = undefined
        dialogChatPrefill = ''
        const target = dialogReturnFocus
        dialogReturnFocus = null
        emit()
        if (target && typeof target.focus === 'function') {
          try { target.focus() } catch {}
        }
      }

      /** v1.3.0: switch between the settings overview and the model picker. */
      function setDialogView(view) {
        const next = view === 'models' ? 'models' : 'overview'
        if (next === dialogView) return
        dialogView = next
        emit()
      }

      function setDialogTab(tab, options = {}) {
        const switching = (tab === 'chat' ? 'chat' : 'settings') !== dialogTab
        dialogTab = tab === 'chat' ? 'chat' : 'settings'
        // Switching tabs always drops the sub-view: Settings lands on the
        // slim overview, and the Chat tab cannot inherit a hidden model-search
        // query that would swallow Escape.
        dialogView = 'overview'
        if (options.round !== undefined) dialogChatRound = options.round
        if (options.prefill !== undefined) dialogChatPrefill = options.prefill
        // Opening the chat tab directly with no round reference starts clean;
        // switching tabs within one dialog keeps any pending round reference.
        if (switching && dialogTab === 'chat' && options.round === undefined && options.prefill === undefined) {
          dialogChatRound = undefined
          dialogChatPrefill = ''
        }
        const sessionId = dialogSessionId
        if (dialogTab === 'chat' && typeof sessionId === 'string' && sessionId.length > 0) {
          void loadSideChat(sessionId).catch(() => {})
        }
        emit()
      }

      // Local side-chat mutations bump this per-session sequence so an older
      // GET (from opening the tab) cannot overwrite a newer question/answer.
      const chatSeq = new Map()

      /** NEXT-16: read the bounded side conversation for a session. */
      async function loadSideChat(sessionId) {
        const key = sessionId ?? '__global__'
        const seq = chatSeq.get(key) ?? 0
        const response = await fetch(`/api/advisor-mode/chat?sessionId=${encodeURIComponent(sessionId ?? '')}`, {
          method: 'GET',
          credentials: 'same-origin',
        })
        const payload = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(payload.error ?? `HTTP ${response.status}`)
        if ((chatSeq.get(key) ?? 0) !== seq) return payload
        const prev = bySession.get(key) ?? {}
        bySession.set(key, { ...prev, chatMessages: Array.isArray(payload.messages) ? payload.messages : [], chatBusy: payload.busy === true })
        emit()
        return payload
      }

      /** NEXT-16: ask the advisor a direct question (or clear the dialogue). */
      async function askSideChat(sessionId, payload) {
        const key = sessionId ?? '__global__'
        chatSeq.set(key, (chatSeq.get(key) ?? 0) + 1)
        const prev = bySession.get(key) ?? {}
        if (payload?.clear !== true) {
          bySession.set(key, { ...prev, chatBusy: true })
          emit()
        }
        try {
          const response = await fetch('/api/advisor-mode/chat', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ ...(sessionId ? { sessionId } : {}), ...payload }),
          })
          const result = await response.json().catch(() => ({}))
          const current = bySession.get(key) ?? {}
          if (Array.isArray(result.messages)) {
            bySession.set(key, { ...current, chatMessages: result.messages, chatBusy: false })
          } else {
            bySession.set(key, { ...current, chatBusy: false })
          }
          const ledger = result.usage
          if (result.spend !== undefined || (ledger !== undefined && typeof ledger.calls === 'number')) {
            bySession.set(key, {
              ...(bySession.get(key) ?? {}),
              ...(ledger !== undefined && typeof ledger.calls === 'number' ? { usage: ledger } : {}),
              ...(result.spend === undefined ? {} : { spend: result.spend }),
            })
          }
          emit()
          if (!response.ok) throw new Error(result.error ?? `HTTP ${response.status}`)
          return result
        } catch (cause) {
          const current = bySession.get(key) ?? {}
          bySession.set(key, { ...current, chatBusy: false })
          emit()
          throw cause
        }
      }

      /** NEXT-15: adopt or dismiss one round of advice; the Host writes the user message. */
      async function submitFeedback(sessionId, payload) {
        const mutationKey = sessionId ?? '__global__'
        localMutationAt.set(mutationKey, (localMutationAt.get(mutationKey) ?? 0) + 1)
        const response = await fetch('/api/advisor-mode/feedback', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ...(sessionId ? { sessionId } : {}), ...payload }),
        })
        const result = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(result.error ?? `HTTP ${response.status}`)
        const key = sessionId ?? '__global__'
        const prev = bySession.get(key)
        if (prev !== undefined && result.reviews !== undefined) {
          bySession.set(key, { ...prev, reviews: result.reviews })
        }
        emit()
        return result
      }

      /** NEXT-18: fetch the Markdown report and trigger a browser download when possible. */
      async function exportReport(sessionId, locale) {
        const response = await fetch(`/api/advisor-mode/report?sessionId=${encodeURIComponent(sessionId ?? '')}&locale=${encodeURIComponent(locale === 'en' ? 'en' : 'zh')}&format=json`, {
          method: 'GET',
          credentials: 'same-origin',
        })
        const result = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(result.error ?? `HTTP ${response.status}`)
        const markdown = typeof result.markdown === 'string' ? result.markdown : ''
        const filename = typeof result.filename === 'string' && result.filename.length > 0 ? result.filename : 'advisor-review-report.md'
        let downloaded = false
        try {
          if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof document !== 'undefined' && typeof document.createElement === 'function') {
            const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
            const url = URL.createObjectURL(blob)
            /** @type {any} */
            const anchor = document.createElement('a')
            anchor.href = url
            anchor.download = filename
            anchor.style = anchor.style ?? {}
            anchor.click?.()
            URL.revokeObjectURL?.(url)
            downloaded = true
          }
        } catch {}
        return { filename, markdown, downloaded }
      }

      function dismissNoConcerns(sessionId, updatedAt) {
        const key = sessionId ?? '__global__'
        dismissedNoConcernsAt.set(key, updatedAt ?? Date.now())
        while (dismissedNoConcernsAt.size > 200) {
          const oldest = dismissedNoConcernsAt.keys().next().value
          if (oldest === undefined) break
          dismissedNoConcernsAt.delete(oldest)
        }
        emit()
      }

      function getDismissedAt(sessionId) {
        return dismissedNoConcernsAt.get(sessionId ?? '__global__') ?? 0
      }

      return {
        // Test seam: deliver a live status without an EventSource.
        injectLive(sessionId, live) {
          bySession.set(sessionId, { ...(bySession.get(sessionId) ?? {}), live, liveRestricted: live !== undefined && live.restricted === true })
          maybeNotify(sessionId, live)
          emit()
        },
        getLocale: () => activeLocaleTag,
        setDialogTab,
        getDialogTab: () => dialogTab,
        setDialogView,
        getDialogView: () => dialogView,
        getChatDraft: () => ({ round: dialogChatRound, prefill: dialogChatPrefill }),
        // Editing the textarea consumes only the prefill hint; the referenced
        // advice round stays attached until the question is sent or the chat
        // is reset.
        clearChatDraft: () => { dialogChatPrefill = '' },
        clearChatRound: () => { dialogChatRound = undefined },
        notificationSettings,
        setNotificationsEnabled,
        maybeNotify,
        loadSideChat,
        askSideChat,
        submitFeedback,
        exportReport,
        subscribe(fn) {
          listeners.add(fn)
          return () => listeners.delete(fn)
        },
        registerDialogHost(id) {
          if (!dialogHosts.includes(id)) dialogHosts.push(id)
          return () => {
            const idx = dialogHosts.indexOf(id)
            if (idx >= 0) dialogHosts.splice(idx, 1)
          }
        },
        isPrimaryDialogHost(id) {
          return dialogHosts[0] === id
        },
        sessionStatus,
        retainEvents,
        retainPoll,
        ensureFullLoad,
        retainSessionWatch,
        bindLocale,
        dispose,
        load,
        update,
        setEnabled,
        setDefaultEnabled,
        openDialog,
        closeDialog,
        getDialog: () => ({ open: dialogOpen, sessionId: dialogSessionId, tab: dialogTab, round: dialogChatRound, prefill: dialogChatPrefill }),
        getDismissedAt,
        dismissNoConcerns,
        cancelReview,
        triggerReview,
        updateRequirements,
        ensureStyle,
        emit,
      }
    }

    function resolveDisplayName(state) {
      const sel = state?.selection
      if (sel === null) return copy.noneShort
      if (sel === undefined) return undefined
      for (const p of state.providers ?? []) {
        if (p.provider !== sel.provider) continue
        for (const m of p.models ?? []) {
          if (m.model === sel.model) return m.name ?? sel.model
        }
      }
      return sel.model
    }

    function useAdvisorSession(store, ctx, sessionId, options = {}) {
      // A settled tool card has nothing left to observe: it must not keep a
      // status subscription, an SSE stream or a poll timer alive.
      const live = options.poll !== false
      const stream = options.events !== false
      // Only the widgets that show a model name need the catalogue; a settled
      // card or a closed dialog host is fine with the next lite poll.
      const full = options.full !== false
      const [, setTick] = useState(0)
      useEffect(() => store.subscribe(() => setTick(n => n + 1)), [store])

      // React immediately when the user switches preset or session status
      // changes. The session-list subscription is shared by every component.
      useEffect(() => {
        if (!live) return
        return store.retainSessionWatch(sessionId)
      }, [store, sessionId, live])

      useEffect(() => {
        if (full) store.ensureFullLoad(sessionId)
        else void store.load(sessionId, false, false).catch(() => {})
      }, [store, sessionId, full])

      const state = store.sessionStatus(sessionId)
      const isRunning = state?.live?.status === 'running'
      // v1.1.0: a session with the advisor switched off stays dormant — no SSE
      // stream and no poll timer until it is enabled (or a review is running).
      const watching = state?.enabled === true || isRunning

      useEffect(() => {
        if (!watching || !stream) return
        return store.retainEvents(sessionId)
      }, [store, sessionId, watching, stream])

      useEffect(() => {
        if (!watching || !live) return
        // Shared per session: one timer serves the pill, the dock, the dialog
        // host and every card instead of one timer each.
        return store.retainPoll(sessionId, isRunning)
      }, [store, sessionId, watching, isRunning, live])

      return state
    }

    function AdvisorDialogHost({ store, ctx, hostId }) {
      const [, setTick] = useState(0)
      useEffect(() => store.subscribe(() => setTick(n => n + 1)), [store])
      useEffect(() => store.registerDialogHost(hostId), [store, hostId])
      const { open, sessionId } = store.getDialog()
      // Three hosts stay mounted for the whole conversation; only the widget
      // that is actually open needs the model directory.
      const state = useAdvisorSession(store, ctx, sessionId, { full: false })

      const [query, setQuery] = useState('')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState(undefined)
      const [alsoDefault, setAlsoDefault] = useState(false)
      const [confirmDisable, setConfirmDisable] = useState(false)
      const [intervalDraft, setIntervalDraft] = useState(null)
      const [guidelinesDraft, setGuidelinesDraft] = useState('')
      const [guidelinesEditing, setGuidelinesEditing] = useState(false)
      const [requirementsEditing, setRequirementsEditing] = useState(false)
      const [requirementsDraft, setRequirementsDraft] = useState('')
      const [requirementsBusy, setRequirementsBusy] = useState(false)
      const [highlight, setHighlight] = useState(0)
      const [keyboardActive, setKeyboardActive] = useState(false)
      // v0.10.0 local UI state (kept after every hook; none is conditional).
      const [chatInput, setChatInput] = useState('')
      const [chatBusyLocal, setChatBusyLocal] = useState(false)
      const [chatError, setChatError] = useState(undefined)
      const [feedbackBusy, setFeedbackBusy] = useState(false)
      const [exporting, setExporting] = useState(false)
      const dialogRef = useRef(null)
      const searchRef = useRef(null)
      const searchWrapRef = useRef(null)
      const summaryRef = useRef(null)
      const listRef = useRef(null)
      const lastDialogOpenRef = useRef(false)
      const previousViewRef = useRef('overview')
      const queryRef = useRef('')
      const dialogViewRef = useRef('overview')

      const isPrimary = store.isPrimaryDialogHost(hostId)
      const activeOpen = open && isPrimary
      const dialogView = store.getDialogView ? store.getDialogView() : 'overview'
      const dialogTab = store.getDialogTab ? store.getDialogTab() : 'settings'
      queryRef.current = query
      dialogViewRef.current = dialogView

      // Prefill the side-chat input when opened with a round reference (from
      // the "追问" button). Runs unconditionally before any early return.
      useEffect(() => {
        if (!activeOpen) {
          lastDialogOpenRef.current = false
          // v1.4.3 (UI-28): do not remount a stale alert when reopening.
          setError(undefined)
          setChatError(undefined)
          return
        }
        if (lastDialogOpenRef.current) return
        lastDialogOpenRef.current = true
        // The prefill itself is derived from the store draft below, so the
        // controlled input only needs its previous local text cleared.
        setChatInput('')
        setChatError(undefined)
      }, [activeOpen])

      // v1.4.3 (UI-28): an error belongs to the pane that showed it; clear it
      // when the tab changes so returning cannot re-announce the old alert.
      useEffect(() => {
        setError(undefined)
        setChatError(undefined)
      }, [dialogTab])

      // v1.3.0 (UI-01): switching between the overview and the model picker
      // unmounts the control that had focus. Hand focus to the new view's
      // entry point instead of dropping it on <body>.
      useEffect(() => {
        if (!activeOpen) {
          previousViewRef.current = 'overview'
          return
        }
        if (dialogView === previousViewRef.current) return
        previousViewRef.current = dialogView
        if (dialogView === 'models') searchRef.current?.focus?.()
        else summaryRef.current?.focus?.()
      }, [activeOpen, dialogView])

      useEffect(() => {
        if (!activeOpen) return
        setError(undefined)
        setQuery('')
        setAlsoDefault(false)
        setConfirmDisable(false)
        setIntervalDraft(null)
        // Seed the rules editor from what is saved, so opening the dialog never
        // shows a stale draft from the previous session.
        const initial = store.sessionStatus(sessionId)
        setGuidelinesDraft(initial.reviewGuidelines ?? '')
        setGuidelinesEditing(false)
        setRequirementsEditing(false)
        setRequirementsDraft('')
        setHighlight(0)
        setKeyboardActive(false)
        void store.load(sessionId, false, true).catch((cause) => {
          setError(cause instanceof Error ? cause.message : String(cause))
        })
        const timer = window.setTimeout(() => {
          (searchRef.current ?? dialogRef.current)?.focus()
        }, 0)
        const onKey = (event) => {
          if (event.defaultPrevented) return
          // UI-13: never swallow an IME composition keystroke as Escape/Enter.
          if (event.isComposing || event.keyCode === 229) return
          if (event.key === 'Escape' && dialogViewRef.current === 'models' && queryRef.current.length > 0) {
            // UI-13: a non-empty search swallows the first Escape.
            event.preventDefault()
            setQuery('')
            setHighlight(0)
            setKeyboardActive(false)
            return
          }
          if (event.key === 'Escape') {
            event.preventDefault()
            store.closeDialog()
            return
          }
          // Keep keyboard focus inside the modal dialog.
          if (event.key === 'Tab') {
            const root = dialogRef.current
            if (root === null || typeof root.querySelectorAll !== 'function') return
            const focusable = Array.from(root.querySelectorAll(
              'button:not([disabled]),summary,input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])',
            )).filter(el => typeof el.tabIndex !== 'number' || el.tabIndex >= 0)
            if (focusable.length === 0) return
            const first = focusable[0]
            const last = focusable[focusable.length - 1]
            const active = document.activeElement
            // The dialog root (tabIndex -1) is the initial focus target; with
            // it active neither Tab nor Shift+Tab would wrap by default, so
            // treat the root / an escaped focus as both ends of the ring.
            const outside = active !== root && typeof root.contains === 'function' && !root.contains(active)
            const atEdge = active === null || active === undefined || active === root || outside
            if (event.shiftKey && (atEdge || active === first)) {
              event.preventDefault()
              last.focus()
            } else if (!event.shiftKey && (atEdge || active === last)) {
              event.preventDefault()
              first.focus()
            }
          }
        }
        window.addEventListener('keydown', onKey)
        return () => {
          window.clearTimeout(timer)
          window.removeEventListener('keydown', onKey)
        }
      }, [activeOpen, store, sessionId])

      const isBlank = state.isBlank !== false || typeof sessionId !== 'string' || sessionId.length === 0
      const scope = isBlank ? 'global' : 'session'
      const current = state.selection
      const intervention = state.intervention ?? 'on_demand'
      const reviewEverySteps = state.reviewEverySteps ?? 10
      const providers = state.providers ?? []

      // A second opinion from the very model doing the work adds little; say so
      // without blocking the choice. The Host reports the session's durable
      // `model/selection` as `mainModel`; without it the hint stays hidden.
      const sameAsMain = current !== null && current !== undefined
        && typeof state.mainModel === 'string' && state.mainModel.length > 0
        && current.model === state.mainModel
        && (typeof state.mainProvider !== 'string' || state.mainProvider.length === 0
          || state.mainProvider === current.provider)
      const intervalDraftValue = intervalDraft === null ? undefined : Number(intervalDraft)
      const intervalDraftValid = intervalDraft !== null && intervalDraft.trim().length > 0
        && Number.isInteger(intervalDraftValue) && intervalDraftValue >= 1 && intervalDraftValue <= 100
      const stepperBase = intervalDraftValid ? intervalDraftValue : reviewEverySteps
      const intervalText = intervalDraft === null ? String(reviewEverySteps) : intervalDraft
      const spendLine = formatSpend(state.usage)

      const normalizedQuery = query.trim().toLowerCase()
      const filteredProviders = useMemo(() => {
        if (!normalizedQuery) return providers
        return providers.map((p) => {
          const pName = (p.name ?? p.provider ?? '').toLowerCase()
          const pMatch = pName.includes(normalizedQuery) || p.provider.toLowerCase().includes(normalizedQuery)
          const models = (p.models ?? []).filter((m) =>
            pMatch
            || (m.name ?? '').toLowerCase().includes(normalizedQuery)
            || (m.model ?? '').toLowerCase().includes(normalizedQuery),
          )
          return { ...p, models }
        }).filter(p => p.models.length > 0 || p.error !== undefined)
      }, [providers, normalizedQuery])

      // Flattened model rows back the search box's arrow-key navigation.
      const flatModels = filteredProviders.flatMap(provider =>
        (provider.models ?? []).map(model => ({ provider: provider.provider, model })))
      const filteredProviderCount = filteredProviders.filter(provider => (provider.models?.length ?? 0) > 0).length
      const modelCountText = copy.modelCount(flatModels.length, filteredProviderCount)

      // Arrow-key navigation must keep the highlighted row visible: a long
      // provider list otherwise moves the selection off screen and Enter picks
      // a model the user cannot see.
      useEffect(() => {
        if (!keyboardActive) return
        const root = listRef.current
        if (root === null || root === undefined || typeof root.querySelector !== 'function') return
        const row = root.querySelector(`[data-adv-index="${highlight}"]`)
        if (row === null || row === undefined || typeof row.scrollIntoView !== 'function') return
        row.scrollIntoView({ block: 'nearest' })
      }, [highlight, keyboardActive])

      // UI-13: keep the sticky provider-heading offset in sync with the real
      // height of the sticky search block (search row + result-count line), so
      // the two never overlap when the locale or the count line changes.
      useEffect(() => {
        if (!activeOpen || dialogView !== 'models') return
        const el = searchWrapRef.current
        if (el === null || el === undefined) return
        const parent = el.parentElement
        if (parent === null || parent === undefined || typeof parent.style?.setProperty !== 'function') return
        const apply = () => {
          const height = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect().height : 0
          if (typeof height === 'number' && height > 0) parent.style.setProperty('--dsh-adv-sticky-top', `${Math.round(height)}px`)
        }
        apply()
        if (typeof ResizeObserver !== 'function') return
        const observer = new ResizeObserver(apply)
        observer.observe(el)
        return () => observer.disconnect()
      }, [activeOpen, dialogView, modelCountText, query])

      if (!activeOpen) return null

      const applyPatch = async (patch, options = {}) => {
        setBusy(true)
        setError(undefined)
        // v1.1.0: an explicit patch.scope (per-session enable toggle on a
        // blank conversation, or a global default write) wins over the form's
        // default scope.
        const effectiveScope = patch.scope ?? scope
        try {
          await store.update(sessionId, {
            ...patch,
            scope: effectiveScope,
            ...(effectiveScope === 'session' && alsoDefault && options.alsoDefault !== false ? { alsoSetDefault: true } : {}),
          })
          return true
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
          return false
        } finally {
          setBusy(false)
        }
      }

      const pickModel = async (providerId, modelObj, effort) => {
        const chosenEffort = effort
          ?? (current && current.provider === providerId && current.model === modelObj.model
            ? current.reasoningEffort
            : modelObj.defaultEffort)
        const patch = {
          provider: providerId,
          model: modelObj.model,
          ...(chosenEffort ? { reasoningEffort: chosenEffort } : {}),
        }
        // v1.1.0: choosing a model in a disabled session turns the advisor on.
        // On a blank session the model itself still saves globally, while the
        // enable switch only applies to this blank conversation's session id.
        if (state.enabled !== true) {
          if (isBlank && state.hostMounted === true && typeof sessionId === 'string' && sessionId.length > 0) {
            await applyPatch({ ...patch, scope: 'global' }, { alsoDefault: false })
            await applyPatch({ enabled: true, scope: 'session' }, { alsoDefault: false })
            return
          }
          // Mid-conversation in Host mode: model + enable both stick to this
          // session; the checkbox above controls "also default".
          await applyPatch({ ...patch, enabled: true, ...(state.hostMounted === true ? { scope: 'session' } : {}) })
          return
        }
        await applyPatch(patch)
      }

      const pickNone = async () => {
        await applyPatch({ clear: true })
        store.closeDialog()
      }

      // UI-10: the interval is one stepper. Enter or blur saves a typed value;
      // the − / + buttons save immediately, clamped to the supported 1–100.
      const commitInterval = () => {
        if (intervalDraft === null) return
        const text = intervalDraft.trim()
        // An emptied field is not an error: blur just reverts to the saved value.
        if (text.length === 0) {
          setIntervalDraft(null)
          return
        }
        const steps = Number(text)
        if (!Number.isInteger(steps) || steps < 1 || steps > 100) {
          setError(`${copy.intervalLabel}: 1–100`)
          return
        }
        setError(undefined)
        setIntervalDraft(null)
        if (steps !== reviewEverySteps) void applyPatch({ reviewEverySteps: steps })
      }
      const stepInterval = (delta) => {
        const next = Math.min(100, Math.max(1, stepperBase + delta))
        setError(undefined)
        setIntervalDraft(null)
        if (next !== reviewEverySteps) void applyPatch({ reviewEverySteps: next })
      }

      const savedGuidelines = state.reviewGuidelines ?? ''
      const guidelinesValue = guidelinesEditing ? guidelinesDraft : savedGuidelines

      // An empty string means "off" for this scope (session) or "clear" (global)
      // while `null` explicitly drops the session override and inherits again.
      const saveGuidelines = async () => {
        if (!guidelinesEditing) return
        // Keep the draft editable when the save fails: the user's text must not
        // silently revert to the saved value while an error is shown.
        if (await applyPatch({ reviewGuidelines: guidelinesDraft })) setGuidelinesEditing(false)
      }

      const inheritGuidelines = () => {
        setGuidelinesEditing(false)
        setGuidelinesDraft('')
        // Inheritance is a session-scope action: it must never delete the global
        // rules the user asked to inherit from.
        void applyPatch({ reviewGuidelines: null }, { alsoDefault: false })
      }

      // NEXT-3: the anchored requirement list, with a small line-per-item editor.
      const requirementItems = state.requirements?.items ?? []
      const requirementsText = requirementsEditing
        ? requirementsDraft
        : requirementItems.map(item => item.text).join('\n')
      const saveRequirements = async () => {
        if (requirementsBusy) return
        setRequirementsBusy(true)
        try {
          const lines = requirementsDraft.split('\n').map(line => line.trim()).filter(line => line.length > 0)
          await store.updateRequirements(sessionId, lines.map(line => ({ text: line })))
          setRequirementsEditing(false)
          setRequirementsDraft('')
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setRequirementsBusy(false)
        }
      }
      const severityBadge = (severity) => {
        if (severity === 'blocker') return copy.severityBlocker
        if (severity === 'major') return copy.severityMajor
        if (severity === 'minor') return copy.severityMinor
        if (severity === 'none') return copy.severityNone
        return undefined
      }
      const triggerLabel = (kind) => copy.triggerKinds?.[kind] ?? kind ?? ''

      // v0.10.0: shared status/actions used by settings, side chat and history.
      const chatDraft = typeof store.getChatDraft === 'function' ? store.getChatDraft() : {}
      // Prefill (e.g. "About round N: ") comes from the store draft; once the
      // user edits the field, the local text takes over and the draft is cleared.
      const chatValue = chatInput.length > 0 ? chatInput : (typeof chatDraft.prefill === 'string' ? chatDraft.prefill : '')
      const chatMessages = state.chatMessages ?? []
      const chatBusy = chatBusyLocal === true || state.chatBusy === true
      const notify = typeof store.notificationSettings === 'function' ? store.notificationSettings() : { enabled: true, permission: 'unsupported' }
      const intervalInfo = state.interval
      const showAdaptive = state.adaptiveInterval !== false && intervalInfo !== undefined && typeof intervalInfo.effective === 'number' && intervalInfo.effective !== reviewEverySteps
      const isCostBudget = state.budget?.reason === 'cost' || state.budget?.reason === 'both'
      const budgetWarning = state.budgetPaused === true || state.budget?.paused === true
      const formatUsdSafe = (usd) => formatUsd(usd)

      const sendChat = async () => {
        const text = chatValue.trim()
        if (text.length === 0 || chatBusy || chatBusyLocal) return
        setChatError(undefined)
        setChatBusyLocal(true)
        try {
          const round = typeof chatDraft.round === 'number' ? chatDraft.round : undefined
          await store.askSideChat(sessionId, { message: text, ...(round === undefined ? {} : { round }) })
          setChatInput('')
          if (typeof store.clearChatDraft === 'function') store.clearChatDraft()
          if (typeof store.clearChatRound === 'function') store.clearChatRound()
        } catch (cause) {
          setChatError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setChatBusyLocal(false)
        }
      }
      const clearChat = async () => {
        if (chatBusy) return
        setChatError(undefined)
        try {
          await store.askSideChat(sessionId, { clear: true })
        } catch (cause) {
          setChatError(cause instanceof Error ? cause.message : String(cause))
        }
      }
      const handleFeedback = async (round, action, excerpt) => {
        if (feedbackBusy) return
        setFeedbackBusy(true)
        try {
          await store.submitFeedback(sessionId, { round, action, ...(excerpt === undefined ? {} : { excerpt }) })
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setFeedbackBusy(false)
        }
      }
      const askFollowup = (round) => {
        if (typeof store.setDialogTab === 'function') {
          store.setDialogTab('chat', { round, prefill: copy.chatPrefillRound(round) })
        }
        setChatInput('')
        setChatError(undefined)
      }
      const reviewByRound = new Map((state.reviews?.recent ?? []).map(item => [item.round, item]))
      const entryStance = (round) => reviewByRound.get(round)?.userAction
      const entryActions = (round, excerpt) => {
        if (typeof round !== 'number' || round <= 0) return null
        const stance = entryStance(round)
        return h('div', { className: 'dsh-adv-entry-actions', key: `actions-${round}` }, [
          stance === 'adopted'
            ? h('span', { className: 'dsh-adv-action-done', key: 'done' }, copy.adoptedBadge)
            : h('button', {
                key: 'adopt',
                type: 'button',
                className: 'dsh-adv-btn dsh-adv-btn-sm dsh-adv-action-btn dsh-adv-feedback-btn',
                'data-kind': 'adopt',
                'data-round': round,
                title: copy.adoptHint,
                disabled: feedbackBusy || stance !== undefined,
                onClick: () => void handleFeedback(round, 'adopt', excerpt),
              }, copy.adopt),
          stance === 'dismissed'
            ? h('span', { className: 'dsh-adv-action-done', key: 'done' }, copy.dismissedBadge)
            : h('button', {
                key: 'dismiss',
                type: 'button',
                className: 'dsh-adv-btn dsh-adv-btn-sm dsh-adv-action-btn dsh-adv-feedback-btn',
                'data-kind': 'dismiss',
                'data-round': round,
                title: copy.ignoreHint,
                disabled: feedbackBusy || stance !== undefined,
                onClick: () => void handleFeedback(round, 'dismiss', excerpt),
              }, copy.ignore),
          h('button', {
            key: 'ask',
            type: 'button',
            className: 'dsh-adv-btn dsh-adv-btn-sm dsh-adv-action-btn dsh-adv-followup-btn',
            'data-round': round,
            title: copy.askHint,
            onClick: () => askFollowup(round),
          }, copy.askAdvisor),
        ])
      }
      const chatPane = h('div', {
        className: 'dsh-adv-chat',
        key: 'chat',
        role: 'tabpanel',
        id: DIALOG_TAB_IDS.panel,
        'aria-labelledby': DIALOG_TAB_IDS.chat,
      }, [
        h('div', { className: 'dsh-adv-hint', key: 'hint' }, copy.chatHint),
        state.restricted === true ? h('div', { className: 'dsh-adv-warn dsh-adv-restricted-hint', key: 'restricted' }, copy.chatRestrictedHint) : null,
        h('div', { className: 'dsh-adv-chat-list', key: 'list' }, chatMessages.length === 0
          ? h('div', { className: 'dsh-adv-hint', key: 'empty' }, copy.chatEmpty)
          : chatMessages.map((item, index) => h('div', {
              className: 'dsh-adv-chat-msg',
              'data-role': item.role === 'user' ? 'user' : 'assistant',
              key: index,
            }, [
              h('div', { className: 'dsh-adv-chat-role', key: 'r' }, `${item.role === 'user' ? copy.chatYou : copy.chatAdvisor}${item.round !== undefined ? ` · #${item.round}` : ''}`),
              h('div', { key: 't' }, String(item.text ?? '')),
            ]))),
        chatError === undefined ? null : h('div', { className: 'dsh-adv-error', key: 'err', role: 'alert', 'aria-atomic': true }, `${copy.error}: ${chatError}`),
        h('textarea', {
          key: 'input',
          className: 'dsh-adv-guidelines-area dsh-adv-chat-input',
          rows: 2,
          'aria-label': copy.chatInputLabel,
          placeholder: copy.chatPlaceholder,
          value: chatValue,
          disabled: chatBusy,
          ref: (el) => fitChatTextarea(el),
          onChange: (e) => {
            // Editing hands control to the local text; the prefilled draft is
            // consumed so deleting the text does not bring the hint back.
            if (typeof store.clearChatDraft === 'function') store.clearChatDraft()
            setChatInput(e.target.value)
            fitChatTextarea(e.target)
          },
          onKeyDown: (e) => {
            // UI-22: an IME uses Enter to commit a candidate; never send while composing.
            if (e.nativeEvent?.isComposing || e.isComposing || e.keyCode === 229) return
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault?.()
              void sendChat()
            }
          },
        }),
        h('div', { className: 'dsh-adv-chat-foot', key: 'foot' }, [
          h('span', { className: 'dsh-adv-hint dsh-adv-chat-keyhint', key: 'keys' }, copy.chatKeyHint),
          chatMessages.length > 0
            ? h('button', { key: 'clear', type: 'button', className: 'dsh-adv-btn dsh-adv-ghost dsh-adv-chat-clear', disabled: chatBusy, onClick: () => void clearChat() }, copy.chatClear)
            : null,
          h('button', {
            key: 'send',
            type: 'button',
            className: 'dsh-adv-btn dsh-adv-primary dsh-adv-chat-send',
            disabled: chatBusy || chatValue.trim().length === 0,
            onClick: () => void sendChat(),
          }, chatBusy ? copy.chatWaiting : copy.chatSend),
        ]),
      ])

      const chatAvailable = !isBlank && current !== null && current !== undefined && state.enabled === true
      const chatUnavailableText = isBlank
        ? copy.chatUnavailableBlank
        : state.enabled !== true
          ? (current === null || current === undefined ? copy.chatUnavailableBoth : copy.chatUnavailableEnable)
          : copy.chatUnavailableModel
      // v1.4.3 (UI-27): roving tabindex — only the selected *available* tab is
      // in the Tab order; the unavailable chat tab is never tabbable. A stale
      // chat selection falls back to settings when chat is no longer available.
      const activeDialogTab = dialogTab === 'chat' && chatAvailable ? 'chat' : 'settings'
      const dialogTabTabbable = activeDialogTab
      const focusDialogTab = (tab) => {
        try {
          const target = typeof document !== 'undefined' ? document.getElementById(DIALOG_TAB_IDS[tab]) : null
          target?.focus?.()
        } catch {}
      }
      const onDialogTabKeyDown = (currentTab, event) => {
        const key = event?.key
        if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'Home' && key !== 'End') return
        if (event.defaultPrevented || event.isComposing || event.nativeEvent?.isComposing || event.keyCode === 229) return
        // UI-27: arrow keys move only between usable tabs, skipping the
        // unavailable chat tab and wrapping at both ends.
        const availableTabs = chatAvailable ? ['settings', 'chat'] : ['settings']
        const currentIndex = availableTabs.indexOf(currentTab)
        if (currentIndex < 0) return
        event.preventDefault?.()
        let targetTab
        if (key === 'ArrowRight') targetTab = availableTabs[(currentIndex + 1) % availableTabs.length]
        else if (key === 'ArrowLeft') targetTab = availableTabs[(currentIndex - 1 + availableTabs.length) % availableTabs.length]
        else if (key === 'Home') targetTab = availableTabs[0]
        else targetTab = availableTabs[availableTabs.length - 1]
        if (targetTab !== dialogTab) {
          setConfirmDisable(false)
          if (typeof store.setDialogTab === 'function') store.setDialogTab(targetTab)
        }
        focusDialogTab(targetTab)
      }
      const modeLabel = intervention === 'hybrid' ? copy.hybrid : intervention === 'proactive' ? copy.proactive : copy.onDemand
      const currentModelName = current === null || current === undefined ? undefined : resolveDisplayName(state)
      const modelSummaryText = currentModelName === undefined ? copy.pick : currentModelName
      const canToggleEnable = state.hostMounted === true || state.available === true
      const showEnableAction = canToggleEnable && state.enabled !== true
      const requirementsSectionShown = state.requirements !== undefined
        && ((state.requirements.items?.length ?? 0) > 0 || requirementsEditing)
      const requirementsSavePrimary = requirementsSectionShown && !showEnableAction
      // v1.3.0: exactly one primary action per view — the enable CTA while the
      // advisor is off (the status bar is shared by overview and model view),
      // the requirements save while editing, otherwise Done.
      const footerPrimary = activeDialogTab !== 'chat' && !showEnableAction
        && !(dialogView === 'overview' && requirementsEditing && requirementsSectionShown)
      const toggleEnable = () => {
        // v1.1.0: the primary toggle applies to THIS conversation (blank or
        // active); the global default is the separate checkbox.
        const targetScope = typeof sessionId === 'string' && sessionId.length > 0 ? 'session' : 'global'
        if (state.enabled === true) {
          if (isBlank) {
            void applyPatch({ enabled: false, scope: targetScope }, { alsoDefault: false })
          } else {
            setConfirmDisable(true)
            // The confirmation banner lives in the overview; coming from the
            // model view we must bring it on screen instead of silently
            // storing a pending confirmation nobody can see.
            if (dialogView !== 'overview' && typeof store.setDialogView === 'function') store.setDialogView('overview')
          }
          return
        }
        setConfirmDisable(false)
        void applyPatch({ enabled: true, scope: targetScope }, { alsoDefault: false })
      }
      const openModels = () => {
        if (typeof store.setDialogView === 'function') store.setDialogView('models')
      }
      const closeModels = () => {
        if (typeof store.setDialogView === 'function') store.setDialogView('overview')
      }
      const refreshModels = () => {
        void store.load(sessionId, true).catch(e => setError(e instanceof Error ? e.message : String(e)))
      }
      const statusControlDisabled = busy || (state.enabled === true && state.live?.status === 'running')

      // UI-03: a fixed one-line status summary right under the title. The
      // switch is the explicit enable toggle once the advisor is on; while it
      // is off the same slot carries the real primary "enable" action (UI-04).
      const statusBar = canToggleEnable
        ? h('div', {
            className: 'dsh-adv-statusbar',
            key: 'statusbar',
            'data-adv-statusbar': true,
            'data-enabled': state.enabled === true,
          }, [
            h('div', { className: 'dsh-adv-status-main', key: 'main' }, [
              h('span', { className: 'dsh-adv-status-dot', key: 'dot', 'aria-hidden': true }),
              h('span', { className: 'dsh-adv-status-seat', key: 'seat' }, copy.seat),
              h('span', { className: 'dsh-adv-status-state', key: 'state' }, state.enabled === true ? copy.onShort : copy.statusOff),
              state.enabled === true ? h('span', { className: 'dsh-adv-status-sep', key: 'sep1' }, '·') : null,
              state.enabled === true
                ? h('button', {
                    key: 'model',
                    type: 'button',
                    className: 'dsh-adv-status-model',
                    // v1.3.5 (UI-23): when narrow screens ellipsize the model name, the full label stays reachable via title.
                    title: `${copy.modelLabel}: ${modelSummaryText}`,
                    'data-adv-open-models': true,
                    onClick: openModels,
                  }, modelSummaryText)
                : null,
              state.enabled === true ? h('span', { className: 'dsh-adv-status-sep dsh-adv-status-sep-meta', key: 'sep2' }, '·') : null,
              state.enabled === true
                ? h('span', { className: 'dsh-adv-status-meta', key: 'meta' },
                    intervention === 'on_demand'
                      ? modeLabel
                      : `${modeLabel} · ${copy.everySteps(reviewEverySteps)}`)
                : null,
            ]),
            state.enabled === true
              ? h('button', {
                  key: 'switch',
                  type: 'button',
                  role: 'switch',
                  className: 'dsh-adv-switch dsh-adv-enable-switch',
                  'aria-checked': true,
                  'aria-label': copy.enableSwitchLabel,
                  title: copy.enableSwitchLabel,
                  disabled: statusControlDisabled,
                  onClick: toggleEnable,
                }, h('span', { className: 'dsh-adv-switch-thumb', key: 'thumb', 'aria-hidden': true }))
              : h('button', {
                  key: 'enable',
                  type: 'button',
                  className: 'dsh-adv-btn dsh-adv-primary dsh-adv-enable-cta',
                  disabled: statusControlDisabled,
                  onClick: toggleEnable,
                }, isBlank ? copy.enableForNewChat : copy.enableForSession),
          ])
        : null

      // UI-05: the report export now lives in a small text menu inside the
      // collapsed advanced section, next to review history, instead of the foot.
      const exportAction = !isBlank && state.ready === true && typeof store.exportReport === 'function'
        ? h('details', { className: 'dsh-adv-more', key: 'more' }, [
            h('summary', {
              key: 's',
              className: 'dsh-adv-btn dsh-adv-ghost dsh-adv-icon dsh-adv-icon-sm dsh-adv-more-trigger',
              title: copy.moreActions,
              'aria-label': copy.moreActions,
            }, '···'),
            h('div', { className: 'dsh-adv-more-list', key: 'list' }, [
              h('button', {
                key: 'export',
                type: 'button',
                className: 'dsh-adv-btn dsh-adv-export-action',
                disabled: exporting,
                title: copy.exportReportHint,
                onClick: async () => {
                  setExporting(true)
                  setError(undefined)
                  try {
                    await store.exportReport(sessionId, store.getLocale?.() === 'en' ? 'en' : 'zh')
                  } catch (cause) {
                    setError(`${copy.exportFailed}: ${cause instanceof Error ? cause.message : String(cause)}`)
                  } finally {
                    setExporting(false)
                  }
                },
              }, copy.exportReport),
            ]),
          ])
        : null

      const notifyOn = notify.enabled === true && notify.permission === 'granted'
      const notifyBlocked = notify.permission === 'unsupported' || notify.permission === 'denied'
      const notifyStatusText = notify.permission === 'unsupported'
        ? copy.notifyUnsupported
        : notify.permission === 'denied'
          ? copy.notifyDenied
          : (notifyOn ? copy.notifyOn : copy.notifyOff)

      // UI-01: everything that is not a first-screen decision lives inside the
      // collapsed "Advanced & history" disclosure.
      const advancedContent = [
        h('div', { className: 'dsh-adv-notify', key: 'notify' }, [
          h('div', { className: 'dsh-adv-switch-row', key: 'row' }, [
            h('label', { className: 'dsh-adv-switch-label', key: 'l', htmlFor: 'dsh-adv-notify-switch' }, copy.notifyLabel),
            h('span', { className: 'dsh-adv-notify-status', key: 's' }, notifyStatusText),
            h('button', {
              key: 'sw',
              id: 'dsh-adv-notify-switch',
              type: 'button',
              role: 'switch',
              className: 'dsh-adv-switch dsh-adv-notify-toggle',
              'aria-checked': notifyOn,
              'aria-label': copy.notifyLabel,
              disabled: notifyBlocked,
              onClick: () => { if (!notifyBlocked) void store.setNotificationsEnabled?.(!notifyOn) },
            }, h('span', { className: 'dsh-adv-switch-thumb', key: 't', 'aria-hidden': true })),
          ]),
          h('div', { className: 'dsh-adv-hint', key: 'h' }, copy.notifyHint),
        ]),
        spendLine === undefined
          ? null
          : h('div', { className: 'dsh-adv-spend dsh-adv-spend-line', key: 'spend' }, `${copy.spendLabel}: ${spendLine}`),
        state.reviews === undefined || state.reviews.reviews === 0
          ? null
          : h('div', { className: 'dsh-adv-spend', key: 'reviews' },
              `${copy.statsLabel}: ${state.reviews.reviews} ${copy.statsReviews} · ${state.reviews.noConcerns ?? 0} ${copy.statsConcerns} · ${state.reviews.advised} ${copy.statsAdvised}` +
                (state.reviews.blockers > 0 ? ` · ${state.reviews.blockers} ${copy.severityBlocker}` : '') +
                (state.reviews.majors > 0 ? ` · ${state.reviews.majors} ${copy.severityMajor}` : '') +
                (state.reviews.minors > 0 ? ` · ${state.reviews.minors} ${copy.severityMinor}` : '')),
        state.reviews?.adoption?.total > 0
          ? h('div', { className: 'dsh-adv-spend', key: 'adoption' },
              `${copy.adoptionLabel}: ${state.reviews.adoption.executed}/${state.reviews.adoption.total} (${Math.round(state.reviews.adoption.rate ?? 0)}%)` +
              (state.reviews.adoption.pendingBlockers > 0 ? ` · ${state.reviews.adoption.pendingBlockers} !` : ''))
          : null,
        h('div', { className: 'dsh-adv-history-row', key: 'history' }, [
          state.reviews?.recent?.length > 0
            ? h('details', { className: 'dsh-adv-recent', key: 'recent' }, [
                h('summary', { key: 's' }, `${copy.recentLabel} (${state.reviews.recent.length})`),
                // FEAT-7: every entry expands to the full advice body, its
                // trigger kind and severity, plus token and timing details.
                ...state.reviews.recent.map((item, index) => {
                  const badge = severityBadge(item.severity)
                  const meta = [
                    triggerLabel(item.kind),
                    badge,
                    typeof item.durationMs === 'number' && item.durationMs > 0 ? `${(item.durationMs / 1000).toFixed(1)}s` : undefined,
                    typeof item.inputTokens === 'number' ? `${copy.spendInput} ${item.inputTokens}` : undefined,
                    typeof item.outputTokens === 'number' ? `${copy.spendOutput} ${item.outputTokens}` : undefined,
                    item.model,
                  ].filter(part => part !== undefined && part !== '').join(' · ')
                  // NEXT-15 / UI-26: keep feedback on the same history entry
                  // instead of repeating non-clean rounds in a second list. The
                  // action row sits outside the per-entry <details> so opening
                  // the outer history disclosure still exposes it immediately.
                  const actions = item.noConcerns !== true && item.severity !== 'none' && typeof item.round === 'number' && item.round > 0
                    ? entryActions(item.round, item.summary)
                    : null
                  const entry = typeof item.body === 'string' && item.body.length > 0
                    ? h('details', { className: 'dsh-adv-recent-entry', key: 'entry' }, [
                        h('summary', { key: 's' }, `[${item.round}] ${item.summary}`),
                        meta.length === 0 ? null : h('div', { className: 'dsh-adv-recent-meta', key: 'm' }, meta),
                        h('div', { className: 'dsh-adv-recent-body', key: 'b' }, item.body),
                      ])
                    : h('div', { className: 'dsh-adv-recent-item', key: 'entry' }, [
                        h('div', { key: 's' }, `[${item.round}] ${item.summary}`),
                        meta.length === 0 ? null : h('div', { className: 'dsh-adv-recent-meta', key: 'm' }, meta),
                      ])
                  return h('div', { className: 'dsh-adv-recent-record', key: index }, [entry, actions])
                }),
              ])
            : h('span', { className: 'dsh-adv-recent-title', key: 'title' }, copy.recentLabel),
          exportAction,
        ]),
        // NEXT-3: the anchored requirement list, user-editable.
        state.requirements !== undefined && (state.requirements.items?.length > 0 || requirementsEditing)
          ? h('details', { className: 'dsh-adv-recent dsh-adv-requirements', key: 'requirements' }, [
              h('summary', { key: 's' }, `${copy.requirementsLabel} (${state.requirements.items?.length ?? 0})` +
                (state.requirements.stale === true ? ` · ${copy.requirementsStale}` : '')),
              h('div', { className: 'dsh-adv-hint', key: 'hint' }, copy.requirementsHint),
              requirementsEditing
                ? h('textarea', {
                    className: 'dsh-adv-guidelines-area',
                    key: 'area',
                    rows: 3,
                    'aria-label': copy.requirementsLabel,
                    placeholder: copy.requirementsPlaceholder,
                    value: requirementsText,
                    onChange: (e) => setRequirementsDraft(e.target.value),
                  })
                : h('div', { className: 'dsh-adv-requirements-list', key: 'list' },
                    ...(state.requirements.items ?? []).map(item =>
                      h('div', { className: 'dsh-adv-recent-item', key: item.id },
                        `${item.id} · ${item.text}${item.source === 'user' ? ' ★' : ''}`))),
              h('div', { className: 'dsh-adv-guidelines-foot', key: 'foot' },
                requirementsEditing
                  ? h('button', {
                      type: 'button',
                      className: requirementsSavePrimary ? 'dsh-adv-btn dsh-adv-primary dsh-adv-requirements-save' : 'dsh-adv-btn dsh-adv-requirements-save',
                      disabled: requirementsBusy,
                      onClick: () => void saveRequirements(),
                    }, copy.requirementsSave)
                  : h('button', {
                      type: 'button',
                      className: 'dsh-adv-btn',
                      onClick: () => {
                        setRequirementsDraft(requirementItems.map(item => item.text).join('\n'))
                        setRequirementsEditing(true)
                      },
                    }, copy.requirementsEdit)),
            ])
          : null,
        h('div', { className: 'dsh-adv-guidelines', key: 'guidelines' }, [
          h('div', { className: 'dsh-adv-scope', key: 'head' }, [
            h('span', { key: 'lbl' }, [
              h('span', { key: 't' }, copy.guidelinesLabel),
              savedGuidelines.length > 0
                ? h('span', { className: 'dsh-adv-badge dsh-adv-badge-gap', key: 'on' }, copy.guidelinesActive)
                : state.reviewGuidelinesDisabled === true
                  ? h('span', { className: 'dsh-adv-badge dsh-adv-badge-gap', key: 'off', 'data-warn': true }, copy.guidelinesDisabled)
                  : null,
            ]),
            !isBlank && state.reviewGuidelinesScope === 'session'
              ? h('button', {
                  key: 'inherit',
                  type: 'button',
                  className: 'dsh-adv-btn dsh-adv-btn-sm dsh-adv-reset',
                  disabled: busy,
                  onClick: () => inheritGuidelines(),
                }, copy.guidelinesInherit)
              : null,
          ]),
          h('div', { className: 'dsh-adv-chips', key: 'chips' }, [
            h('span', { className: 'dsh-adv-chips-label', key: 'lbl' }, copy.guidelinesTemplates),
            ...reviewTemplates(copy).map(template => h('button', {
              key: template.id,
              type: 'button',
              className: 'dsh-adv-btn dsh-adv-btn-sm dsh-adv-chip',
              'data-chip': template.id,
              'aria-pressed': draftHasRule(guidelinesValue, template.rule),
              disabled: busy,
              title: template.rule,
              onClick: () => {
                // Editing the draft (rather than saving at once) keeps the
                // existing explicit "save rules" step in charge.
                setGuidelinesEditing(true)
                setGuidelinesDraft(toggleRuleLine(guidelinesValue, template.rule))
              },
            }, template.label)),
            state.repoRulesActive === true
              ? h('span', { className: 'dsh-adv-badge dsh-adv-badge-end', key: 'repo' }, copy.repoRulesBadge)
              : null,
          ]),
          h('textarea', {
            key: 'area',
            className: 'dsh-adv-guidelines-area',
            'aria-label': copy.guidelinesLabel,
            placeholder: copy.guidelinesPlaceholder,
            value: guidelinesValue,
            disabled: busy,
            onChange: (e) => {
              setGuidelinesEditing(true)
              setGuidelinesDraft(e.target.value)
            },
          }),
          h('div', { className: 'dsh-adv-guidelines-foot', key: 'foot' },
            h('button', {
              key: 'save',
              type: 'button',
              className: 'dsh-adv-btn',
              disabled: busy || !guidelinesEditing,
              onClick: () => void saveGuidelines(),
            }, copy.guidelinesSave)),
        ]),
      ]

      const modelsPane = h('div', {
        className: 'dsh-adv-body dsh-adv-models',
        key: 'models',
        'data-adv-view': 'models',
        role: 'tabpanel',
        id: DIALOG_TAB_IDS.panel,
        'aria-labelledby': DIALOG_TAB_IDS.settings,
      }, [
        h('div', { className: 'dsh-adv-models-head', key: 'models-head' }, [
          h('button', {
            key: 'back',
            type: 'button',
            className: 'dsh-adv-btn dsh-adv-back-btn',
            'data-adv-back': true,
            onClick: closeModels,
          }, `← ${copy.backToSettings}`),
          h('span', { className: 'dsh-adv-models-title', key: 'title' }, copy.pick),
        ]),
        h('div', { className: 'dsh-adv-search-wrap', key: 'search', ref: searchWrapRef }, [
          h('div', { className: 'dsh-adv-search-row', key: 'row' }, [
            h('div', { className: 'dsh-adv-search-field', key: 'field' }, [
              h(SearchGlyph, { key: 'icon', className: 'dsh-adv-search-icon' }),
              h('input', {
                ref: searchRef,
                type: 'search',
                className: 'dsh-adv-search',
                'aria-label': copy.searchPlaceholder,
                placeholder: copy.searchPlaceholder,
                value: query,
                onChange: (e) => {
                  setQuery(e.target.value)
                  setHighlight(0)
                  setKeyboardActive(false)
                },
                onKeyDown: (e) => {
                  if (e.nativeEvent?.isComposing || e.isComposing || e.keyCode === 229) {
                    // Do not let an IME-composition Escape reach the dialog handler.
                    if (e.key === 'Escape') e.stopPropagation?.()
                    return
                  }
                  if (e.key === 'ArrowDown') {
                    e.preventDefault()
                    setKeyboardActive(true)
                    setHighlight(index => Math.min(flatModels.length - 1, index + 1))
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault()
                    setKeyboardActive(true)
                    setHighlight(index => Math.max(0, index - 1))
                  } else if (e.key === 'Enter' && flatModels.length > 0) {
                    e.preventDefault()
                    const hit = flatModels[Math.min(highlight, flatModels.length - 1)]
                    if (hit !== undefined) void pickModel(hit.provider, hit.model)
                  } else if (e.key === 'Escape' && query.length > 0) {
                    // UI-13: first Escape clears the query; the window-level
                    // Escape handler closes the dialog only on the next press.
                    e.preventDefault()
                    e.stopPropagation?.()
                    e.nativeEvent?.stopImmediatePropagation?.()
                    setQuery('')
                    setHighlight(0)
                    setKeyboardActive(false)
                  }
                },
              }),
              query.length > 0
                ? h('button', {
                    key: 'clear',
                    type: 'button',
                    className: 'dsh-adv-btn dsh-adv-ghost dsh-adv-icon dsh-adv-icon-sm dsh-adv-search-clear',
                    title: copy.clearSearch,
                    'aria-label': copy.clearSearch,
                    onClick: () => {
                      setQuery('')
                      setHighlight(0)
                      setKeyboardActive(false)
                      searchRef.current?.focus?.()
                    },
                  }, '×')
                : null,
            ]),
            h('button', {
              key: 'refresh',
              type: 'button',
              className: 'dsh-adv-btn dsh-adv-icon dsh-adv-refresh-btn',
              title: copy.refresh,
              'aria-label': copy.refresh,
              disabled: busy,
              onClick: refreshModels,
            }, h(RefreshGlyph)),
          ]),
          h('div', { className: 'dsh-adv-search-meta', key: 'meta', role: 'status', 'aria-live': 'polite' }, modelCountText),
        ]),
        h('div', { className: 'dsh-adv-list', key: 'list', ref: listRef }, [
          h('button', {
            key: '__none__',
            type: 'button',
            className: 'dsh-adv-row',
            'aria-current': current === null,
            disabled: busy,
            onClick: () => void pickNone(),
          }, [
            h('div', { className: 'dsh-adv-row-main', key: 'm' }, [
              h('span', { className: 'dsh-adv-row-name', key: 'n' }, copy.noneRow),
              h('span', { className: 'dsh-adv-id', key: 'd' }, copy.noneDesc),
            ]),
            h('span', { className: 'dsh-adv-radio', 'data-checked': current === null, 'aria-hidden': true, key: 'c' }),
          ]),
          !state.ready || state.providers === undefined
            ? h('div', { className: 'dsh-adv-status', key: 'loading' }, copy.loading)
            : providers.length === 0
              ? h('div', { className: 'dsh-adv-status dsh-adv-empty', key: 'empty' }, [
                  h(SearchGlyph, { key: 'i', className: 'dsh-adv-empty-icon' }),
                  h('span', { key: 't' }, copy.empty),
                ])
              : filteredProviders.length === 0
                ? h('div', { className: 'dsh-adv-status dsh-adv-empty', key: 'nomatch' }, [
                    h(SearchGlyph, { key: 'i', className: 'dsh-adv-empty-icon' }),
                    h('span', { key: 't' }, copy.noMatch),
                  ])
                : filteredProviders.map(provider =>
                    h('div', { className: 'dsh-adv-group', key: provider.provider }, [
                      h('h3', { key: 'h' }, provider.name ?? provider.provider),
                      provider.error === undefined ? null : h('div', { className: 'dsh-adv-status', key: 'pe' }, provider.error),
                      ...(provider.models ?? []).map((model) => {
                        const selected = current !== null && current !== undefined
                          && current.provider === provider.provider && current.model === model.model
                        const ctxLabel = formatContext(model.contextWindow)
                        const largeContext = typeof model.contextWindow === 'number' && model.contextWindow >= 500_000
                        const efforts = model.efforts ?? []
                        const flatIndex = flatModels.findIndex(entry =>
                          entry.provider === provider.provider && entry.model.model === model.model)
                        return h(React.Fragment, { key: `${provider.provider}/${model.model}` }, [
                          h('button', {
                            key: 'row',
                            type: 'button',
                            className: 'dsh-adv-row',
                            'aria-current': selected,
                            'data-active': keyboardActive && flatIndex === highlight,
                            'data-adv-index': flatIndex >= 0 ? flatIndex : undefined,
                            disabled: busy,
                            onClick: () => void pickModel(provider.provider, model),
                          }, [
                            h('div', { className: 'dsh-adv-row-main', key: 'm' }, [
                              h('div', { className: 'dsh-adv-row-top', key: 'top' }, [
                                h('span', { className: 'dsh-adv-row-name', key: 'n' }, model.name ?? model.model),
                                ctxLabel
                                  ? h('span', {
                                      className: 'dsh-adv-badge',
                                      key: 'ctx',
                                      ...(largeContext
                                        ? { role: 'img', 'aria-label': `${ctxLabel} · ${copy.largeCtxBadge}`, title: copy.largeCtxBadge }
                                        : {}),
                                    }, ctxLabel)
                                  : null,
                                model.supportsImages
                                  ? h('span', {
                                      className: 'dsh-adv-vision-mark',
                                      key: 'vis',
                                      role: 'img',
                                      'aria-label': copy.visionBadge,
                                      title: copy.visionBadge,
                                    }, h(VisionGlyph))
                                  : null,
                                model.restricted ? h('span', { className: 'dsh-adv-badge', 'data-warn': true, key: 'restricted', title: copy.restrictedHint }, copy.restrictedBadge) : null,
                              ]),
                              h('span', { className: 'dsh-adv-id', key: 'id' }, `${provider.provider} / ${model.model}`),
                            ]),
                            h('span', { className: 'dsh-adv-radio', 'data-checked': selected, 'aria-hidden': true, key: 'c' }),
                          ]),
                          selected && efforts.length > 0
                            ? h('div', { className: 'dsh-adv-efforts', key: 'eff' }, [
                                h('span', { className: 'dsh-adv-efforts-lbl', key: 'el' }, `${copy.effortLabel}:`),
                                ...efforts.map((eff) => {
                                  const activeEff = (current?.reasoningEffort ?? model.defaultEffort) === eff
                                  return h('button', {
                                    key: eff,
                                    type: 'button',
                                    className: 'dsh-adv-btn dsh-adv-btn-sm dsh-adv-effort-btn',
                                    'data-effort': eff,
                                    'aria-pressed': activeEff,
                                    disabled: busy,
                                    onClick: () => void pickModel(provider.provider, model, eff),
                                  }, formatEffort(eff))
                                }),
                                h('button', {
                                  key: '__default__',
                                  type: 'button',
                                  className: 'dsh-adv-btn dsh-adv-btn-sm dsh-adv-effort-btn',
                                  'aria-pressed': current?.reasoningEffort === undefined,
                                  disabled: busy,
                                  onClick: () => void applyPatch({ provider: provider.provider, model: model.model }),
                                }, copy.effortDefault),
                              ])
                            : null,
                        ])
                      }),
                    ]),
                  ),
        ]),
      ])
      const scopeWidgets = []
      if (state.hostMounted === true) {
        if (isBlank) {
          // Global default entry appears only on the home / new-chat screen.
          scopeWidgets.push(h('label', { className: 'dsh-adv-checklabel', key: 'default-enable' }, [
            h('span', { className: 'dsh-adv-checkbox', key: 'box' }, [
              h('input', {
                key: 'cb',
              type: 'checkbox',
              className: 'dsh-adv-default-enable-toggle',
              checked: (state.globalEnabled ?? state.defaultEnabled) === true,
              disabled: busy,
              onChange: (e) => {
                const checked = e.target.checked === true
                // write through store.update directly: this is an explicit
                // global default and never merges with a session change.
                void (async () => {
                  setBusy(true)
                  setError(undefined)
                  try {
                    await store.update(sessionId, { enabled: checked, scope: 'global' })
                  } catch (cause) {
                    setError(cause instanceof Error ? cause.message : String(cause))
                  } finally {
                    setBusy(false)
                  }
                })()
                },
              }),
              h('span', { className: 'dsh-adv-checkbox-mark', key: 'mark', 'aria-hidden': true }),
            ]),
            h('span', { key: 't' }, copy.defaultEnableNew),
          ]))
        } else {
          // UI-06: in an active chat only this one secondary scope checkbox is
          // shown — no conflicting "applies to this chat only" sentence.
          scopeWidgets.push(h('label', { className: 'dsh-adv-checklabel', key: 'also-default' }, [
            h('span', { className: 'dsh-adv-checkbox', key: 'box' }, [
              h('input', {
                key: 'cb',
                type: 'checkbox',
                className: 'dsh-adv-also-default-toggle',
                checked: alsoDefault,
                onChange: (e) => setAlsoDefault(e.target.checked),
              }),
              h('span', { className: 'dsh-adv-checkbox-mark', key: 'mark', 'aria-hidden': true }),
            ]),
            h('span', { key: 'txt' }, copy.alsoDefault),
          ]))
        }
      } else if (!isBlank) {
        scopeWidgets.push(h('span', { key: 'scope-only' }, copy.scopeSessionOnly))
      }
      if (!isBlank && state.hasSessionOverride === true) {
        scopeWidgets.push(h('button', {
          key: 'reset',
          type: 'button',
          className: 'dsh-adv-btn dsh-adv-btn-sm dsh-adv-reset',
          disabled: busy,
          onClick: () => void applyPatch({ reset: true }),
        }, copy.followDefault))
      }
      const scopeRow = scopeWidgets.length > 0 ? h('div', { className: 'dsh-adv-scope', key: 'scope' }, scopeWidgets) : null

      // UI-10: three selectable cards; the explanation lives inside each card.
      const modeCard = (value, title, description) => {
        const checked = intervention === value
        return h('button', {
          key: value,
          type: 'button',
          role: 'radio',
          'aria-checked': checked,
          className: 'dsh-adv-mode-card',
          disabled: busy,
          onClick: () => void applyPatch({ intervention: value }),
        }, [
          h('span', { className: 'dsh-adv-mode-card-head', key: 'head' }, [
            h('span', { className: 'dsh-adv-mode-card-title', key: 'title' }, title),
            h('span', { className: 'dsh-adv-mode-mark', key: 'mark', 'aria-hidden': true }),
          ]),
          h('span', { className: 'dsh-adv-mode-card-desc', key: 'desc' }, description),
        ])
      }

      const overviewPane = h('div', {
        className: 'dsh-adv-body dsh-adv-overview',
        key: 'overview',
        'data-adv-view': 'overview',
        role: 'tabpanel',
        id: DIALOG_TAB_IDS.panel,
        'aria-labelledby': DIALOG_TAB_IDS.settings,
      }, [
        confirmDisable
          ? h('div', { className: 'dsh-adv-disable-confirm', key: 'confirm-disable' }, [
              h('div', { key: 'warn' }, copy.disableMidSessionWarn),
              h('div', { className: 'dsh-adv-disable-confirm-actions', key: 'actions' }, [
                h('button', {
                  key: 'confirm',
                  type: 'button',
                  className: 'dsh-adv-btn dsh-adv-disable-confirm-yes',
                  disabled: busy,
                  onClick: () => {
                    setConfirmDisable(false)
                    void applyPatch({ enabled: false, scope: typeof sessionId === 'string' && sessionId.length > 0 ? 'session' : 'global' }, { alsoDefault: false })
                  },
                }, copy.disableConfirm),
                h('button', {
                  key: 'cancel',
                  type: 'button',
                  className: 'dsh-adv-btn dsh-adv-disable-confirm-no',
                  disabled: busy,
                  onClick: () => setConfirmDisable(false),
                }, copy.disableCancel),
              ]),
            ])
          : null,
        // UI-01: the model picker is one summary row; the list lives on its own view.
        h('button', {
          key: 'model-summary',
          type: 'button',
          className: 'dsh-adv-model-row',
          ref: summaryRef,
          'data-adv-open-models': true,
          onClick: openModels,
        }, [
          h('span', { className: 'dsh-adv-model-row-main', key: 'm' }, [
            h('span', { className: 'dsh-adv-field-label', key: 'l' }, copy.modelLabel),
            h('span', { className: 'dsh-adv-model-row-value', key: 'v' }, modelSummaryText),
          ]),
          h('span', { className: 'dsh-adv-model-row-action', key: 'a' }, copy.changeModel),
          h(ChevronRight, { key: 'c' }),
        ]),
        scopeRow,
        h('div', { className: 'dsh-adv-mode', key: 'mode' }, [
          h('div', { className: 'dsh-adv-section-label', key: 'lbl' }, copy.interventionLabel),
          h('div', { className: 'dsh-adv-mode-cards', role: 'radiogroup', 'aria-label': copy.interventionLabel, key: 'cards' }, [
            modeCard('on_demand', copy.onDemand, copy.onDemandHint),
            modeCard('proactive', copy.proactive, copy.proactiveHint),
            modeCard('hybrid', copy.hybrid, copy.hybridHint),
          ]),
        ]),
        intervention !== 'on_demand' ? h('div', { className: 'dsh-adv-intervals', key: 'iv' }, [
          h('span', { className: 'dsh-adv-interval-label', key: 'il' }, copy.intervalLabel),
          h('span', { className: 'dsh-adv-interval-unit', key: 'every' }, copy.intervalEvery),
          h('div', { className: 'dsh-adv-stepper', key: 'stepper' }, [
            h('button', {
              key: 'down',
              type: 'button',
              className: 'dsh-adv-btn dsh-adv-icon dsh-adv-icon-sm dsh-adv-stepper-btn',
              'aria-label': copy.intervalStepDown,
              disabled: busy || stepperBase <= 1,
              onMouseDown: (e) => e.preventDefault(),
              onClick: () => stepInterval(-1),
            }, '−'),
            h('input', {
              key: 'value',
              type: 'number',
              min: 1,
              max: 100,
              className: 'dsh-adv-int-input',
              'aria-label': copy.intervalLabel,
              value: intervalText,
              disabled: busy,
              onChange: (e) => setIntervalDraft(e.target.value),
              onBlur: () => commitInterval(),
              onKeyDown: (e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  commitInterval()
                } else if (e.key === 'Escape' && intervalDraft !== null) {
                  // First Escape reverts the draft without closing the dialog;
                  // the window-level Escape handler only fires for the next one.
                  e.preventDefault()
                  e.stopPropagation?.()
                  e.nativeEvent?.stopImmediatePropagation?.()
                  setIntervalDraft(null)
                  setError(undefined)
                }
              },
            }),
            h('button', {
              key: 'up',
              type: 'button',
              className: 'dsh-adv-btn dsh-adv-icon dsh-adv-icon-sm dsh-adv-stepper-btn',
              'aria-label': copy.intervalStepUp,
              disabled: busy || stepperBase >= 100,
              onMouseDown: (e) => e.preventDefault(),
              onClick: () => stepInterval(1),
            }, '+'),
          ]),
          h('span', { className: 'dsh-adv-interval-unit', key: 'unit' }, copy.stepsUnit),
        ]) : null,
        sameAsMain ? h('div', { className: 'dsh-adv-warn', key: 'same' }, copy.sameModelHint) : null,
        showAdaptive && typeof copy.adaptiveInterval === 'function'
          ? h('div', { className: 'dsh-adv-hint dsh-adv-adaptive', key: 'adaptive' }, copy.adaptiveInterval(intervalInfo.effective))
          : null,
        budgetWarning
          ? h('div', { className: 'dsh-adv-warn', key: 'budget' }, isCostBudget && typeof copy.costBudgetPausedHint === 'function'
            ? copy.costBudgetPausedHint(formatUsdSafe(state.budget?.costSpent ?? state.usage?.costUsd ?? 0), formatUsdSafe(state.budget?.costLimit ?? state.maxTaskCostUsd))
            : copy.budgetPausedHint)
          : null,
        h('details', { className: 'dsh-adv-advanced', key: 'advanced' }, [
          h('summary', { key: 'sum' }, copy.advancedLabel),
          h('div', { className: 'dsh-adv-advanced-body', key: 'body' }, advancedContent),
        ]),
      ])

      return ReactDOM.createPortal(
        h('div', {
          className: 'dsh-adv-overlay',
          role: 'presentation',
          onMouseDown: (e) => {
            if (e.target === e.currentTarget) store.closeDialog()
          },
        }, h('div', {
          className: 'dsh-adv-dialog',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': copy.title,
          tabIndex: -1,
          ref: dialogRef,
          'data-adv-view': activeDialogTab === 'chat' ? 'chat' : dialogView,
        }, [
          h('div', { className: 'dsh-adv-head', key: 'head' }, [
            h('div', { className: 'dsh-adv-head-top', key: 'top' }, [
              h('h2', { key: 't' }, copy.title),
              h('button', {
                key: 'x',
                type: 'button',
                className: 'dsh-adv-btn dsh-adv-ghost dsh-adv-icon dsh-adv-close',
                'aria-label': copy.close,
                title: copy.close,
                onClick: () => store.closeDialog(),
              }, '×'),
            ]),
            h('details', { className: 'dsh-adv-scope-help', key: 'detail' }, [
              h('summary', { key: 's', className: 'dsh-adv-scope-summary' }, [
                h('span', { key: 't', className: 'dsh-adv-head-short' }, copy.detailShort),
                h('span', { key: 'l', className: 'dsh-adv-scope-link' }, copy.dataScope),
              ]),
              h('p', { key: 'p', className: 'dsh-adv-head-detail' }, copy.detail),
            ]),
            state.restricted === true && activeDialogTab !== 'chat' ? h('div', { className: 'dsh-adv-warn dsh-adv-restricted-hint', key: 'restricted' }, copy.restrictedHint) : null,
          ]),
          activeDialogTab !== 'chat' ? statusBar : null,
          h('div', { className: 'dsh-adv-tabs', key: 'tabs', role: 'tablist', 'aria-label': copy.title }, [
            h('button', {
              key: 'settings',
              type: 'button',
              id: DIALOG_TAB_IDS.settings,
              role: 'tab',
              className: 'dsh-adv-tab',
              'aria-selected': activeDialogTab !== 'chat',
              'aria-controls': DIALOG_TAB_IDS.panel,
              tabIndex: dialogTabTabbable === 'settings' ? 0 : -1,
              onClick: () => {
                setConfirmDisable(false)
                if (typeof store.setDialogTab === 'function') store.setDialogTab('settings')
              },
              onKeyDown: (e) => onDialogTabKeyDown('settings', e),
            }, copy.tabSettings),
            h('button', {
              key: 'chat',
              type: 'button',
              id: DIALOG_TAB_IDS.chat,
              role: 'tab',
              className: 'dsh-adv-tab dsh-adv-chat-tab',
              'aria-selected': activeDialogTab === 'chat',
              'aria-controls': DIALOG_TAB_IDS.panel,
              'aria-disabled': chatAvailable ? undefined : 'true',
              'aria-describedby': chatAvailable ? undefined : 'dsh-adv-chat-tab-reason',
              tabIndex: dialogTabTabbable === 'chat' ? 0 : -1,
              title: chatAvailable ? undefined : chatUnavailableText,
              onClick: () => {
                if (!chatAvailable) return
                setConfirmDisable(false)
                if (typeof store.setDialogTab === 'function') store.setDialogTab('chat')
              },
              onMouseDown: (e) => { if (!chatAvailable) e.preventDefault?.() },
              onKeyDown: (e) => onDialogTabKeyDown('chat', e),
            }, copy.tabChat),
          ]),
          !chatAvailable ? h('div', { className: 'dsh-adv-tab-reason', id: 'dsh-adv-chat-tab-reason', key: 'chat-reason' }, chatUnavailableText) : null,
          activeDialogTab === 'chat' ? chatPane : (dialogView === 'models' ? modelsPane : overviewPane),
          error === undefined ? null : h('div', { className: 'dsh-adv-error', key: 'err', role: 'alert', 'aria-atomic': true }, `${copy.error}: ${error}`),
          activeDialogTab !== 'chat' ? h('div', { className: 'dsh-adv-foot', key: 'foot' }, [
            h('button', {
              key: 'done',
              type: 'button',
              className: footerPrimary ? 'dsh-adv-btn dsh-adv-primary dsh-adv-done-action' : 'dsh-adv-btn dsh-adv-done-action',
              onClick: () => store.closeDialog(),
            }, copy.done),
          ]) : null,
        ])),
        document.body,
      )
    }

    function AdvisorPill({ store, ctx, sessionId, placement }) {
      const state = useAdvisorSession(store, ctx, sessionId)
      const btnRef = useRef(null)
      const [now, setNow] = useState(() => Date.now())

      const live = state?.live
      const running = live?.status === 'running'
      useEffect(() => {
        if (!running) return
        const id = window.setInterval(() => setNow(Date.now()), 1000)
        return () => window.clearInterval(id)
      }, [running])

      // v1.1.0 (DECOUPLE-5): hero shows a lightweight toggle on every
      // available preset; the header pill only appears for an enabled session
      // (or while one is running), so ordinary conversations stay clean.
      const available = state.available === true || state.active === true
      if (!available) return null
      if (placement === 'hero' && !state.isBlank) return null
      if (placement === 'header' && (state.isBlank || (state.enabled !== true && !running))) return null

      const modelName = resolveDisplayName(state)
      const effort = state.selection && state.selection.reasoningEffort
      // A running call reports the route that is actually answering (which may
      // be a restricted fallback); once it settles, the badge follows the
      // currently selected route again.
      const restrictedNow = state.restricted === true || (state.live?.status === 'running' && state.live?.restricted === true)
      const isProactive = state.intervention === 'proactive'
      const isHybrid = state.intervention === 'hybrid'
      const elapsedSec = running && typeof live.startedAt === 'number'
        ? Math.max(0, Math.floor((now - live.startedAt) / 1000))
        : 0

      let textLabel
      if (running) {
        const prefix = waitingLabel(live.kind)
        textLabel = elapsedSec >= 2 ? `${prefix} · ${elapsedSec}s` : prefix
      } else if (state.enabled !== true) {
        textLabel = `${copy.seat} · ${copy.offShort}`
      } else if (modelName === undefined) {
        textLabel = copy.pick
      } else {
        textLabel = `${copy.seat} · ${modelName}${effort ? ` (${formatEffort(effort)})` : ''}`
      }

      // The pill is the always-visible surface: put the full picture in its
      // tooltip instead of widening it.
      const modeLabel = isProactive ? copy.proactive : isHybrid ? copy.hybrid : copy.onDemand
      const spendText = formatSpend(state.usage)
      const pillTitle = state.enabled !== true
        ? [copy.title, copy.disabledHint].join(' · ')
        : [
            copy.title,
            modelName === undefined ? copy.pick : `${copy.seat}: ${modelName}${effort ? ` (${formatEffort(effort)})` : ''}`,
            `${copy.interventionLabel}: ${modeLabel}`,
            ...(restrictedNow ? [copy.restrictedHint] : []),
            ...(spendText === undefined ? [] : [spendText]),
          ].join(' · ')

      // UI-17: exactly three states (off / on / running) drive one shared look
      // in both the hero and the session header. Old attributes stay for the
      // host contract tests, but visuals key off data-state only.
      const pillState = running ? 'running' : state.enabled !== true ? 'off' : 'on'

      return h('button', {
        ref: btnRef,
        type: 'button',
        className: 'dsh-adv-pill',
        'data-state': pillState,
        'data-placement': placement,
        'data-empty': state.enabled === true && modelName === undefined && !running,
        'data-disabled': pillState === 'off',
        'data-running': running,
        title: pillTitle,
        onClick: () => store.openDialog(sessionId, btnRef.current),
      },
      running ? h(SpinnerGlyph, { key: 'icon' }) : pillState === 'off' ? h(PowerGlyph, { key: 'icon' }) : h(AdvisorGlyph, { key: 'icon' }),
      h('span', { className: 'dsh-adv-pill-name', key: 'name' }, textLabel),
      restrictedNow && !running && state.enabled === true ? h('span', { className: 'dsh-adv-pill-tag', 'data-warn': 'true', title: copy.restrictedHint, key: 'restricted' }, copy.restrictedBadge) : null,
      isProactive && !running && state.enabled === true ? h('span', { className: 'dsh-adv-pill-tag', key: 'proactive' }, copy.proactiveTag) : null,
      isHybrid && !running && state.enabled === true ? h('span', { className: 'dsh-adv-pill-tag', key: 'hybrid' }, copy.hybrid) : null,
      // UI-17: the trailing chevron marks the pill as an expandable settings entry.
      h(ChevronRight, { className: 'dsh-adv-pill-chev', key: 'chevron' }))
    }

    /**
     * FEAT-1: one-click "review now" beside the header pill.
     *
     * Visible only when the advisor is configured for an active conversation
     * and nothing is running; the click starts a review without changing the
     * intervention mode, and the result arrives through the dock.
     */
    function AdvisorReviewButton({ store, ctx, sessionId }) {
      const state = useAdvisorSession(store, ctx, sessionId)
      const [busy, setBusy] = useState(false)
      if ((state.available !== true && state.active !== true) || state.enabled !== true || state.isBlank === true) return null
      if (state.selection === undefined || state.selection === null) return null
      if (state.live?.status === 'running') return null

      // UI-18: a quiet icon button instead of a second pill — the accessible
      // name and the native tooltip keep both "review now" and its hint.
      return h('button', {
        type: 'button',
        className: 'dsh-adv-btn dsh-adv-ghost dsh-adv-icon dsh-adv-review-now',
        title: copy.reviewNowHint,
        'aria-label': copy.reviewNow,
        'aria-busy': busy ? 'true' : undefined,
        disabled: busy,
        'data-running': busy,
        onClick: () => {
          setBusy(true)
          void store.triggerReview(sessionId).catch(() => {}).finally(() => setBusy(false))
        },
      },
      busy ? h(SpinnerGlyph) : h(ReviewNowGlyph))
    }

    function AdvisorModelMenuOption({ store, ctx, sessionId, locked, dismiss }) {
      const state = useAdvisorSession(store, ctx, sessionId)
      // v1.1.0: always present in the composer model menu on every available
      // preset; its value shows whether the advisor is off or which model runs.
      if (state.available !== true && state.active !== true) return null

      const modelName = resolveDisplayName(state)
      const effort = state.selection && state.selection.reasoningEffort
      const valueText = state.enabled !== true
        ? copy.offShort
        : modelName === undefined
          ? copy.pick
          : effort
            ? `${modelName} · ${formatEffort(effort)}`
            : modelName

      return h('button', {
        type: 'button',
        role: 'menuitem',
        className: 'dsh-adv-menu-cell',
        disabled: locked === true,
        onClick: () => {
          dismiss?.()
          store.openDialog(sessionId, null)
        },
      }, [
        h('span', { className: 'dsh-adv-menu-label', key: 'l' }, copy.seat),
        h('span', { className: 'dsh-adv-menu-val', key: 'v' }, valueText),
        h(ChevronRight, { className: 'dsh-adv-menu-chev', key: 'c' }),
      ])
    }

    function AdvisorLiveDock({ store, ctx, sessionId }) {
      const state = useAdvisorSession(store, ctx, sessionId)
      const [now, setNow] = useState(() => Date.now())
      const live = state?.live
      const running = live?.status === 'running'

      useEffect(() => {
        if (!running) return
        const id = window.setInterval(() => setNow(Date.now()), 1000)
        return () => window.clearInterval(id)
      }, [running])

      // The quiet result banners have a TTL, but nothing else re-renders when it
      // expires: schedule exactly the moment the banner becomes stale.
      const liveStatus = live?.status
      const liveUpdatedAt = typeof live?.updatedAt === 'number' ? live.updatedAt : undefined
      useEffect(() => {
        if (running) return
        if (liveStatus !== 'no_concerns' && liveStatus !== 'unavailable' && liveStatus !== 'cancelled' && liveStatus !== 'advice') return
        if (liveUpdatedAt === undefined) return
        const ttl = liveStatus === 'unavailable' ? 20_000 : liveStatus === 'cancelled' ? 8_000 : liveStatus === 'advice' ? 30_000 : 15_000
        const remaining = ttl - (Date.now() - liveUpdatedAt)
        if (remaining <= 0) return
        const id = window.setTimeout(() => setNow(Date.now()), remaining + 100)
        return () => window.clearTimeout(id)
      }, [running, liveStatus, liveUpdatedAt])

      const dockAvailable = state.available === true || state.active === true
      if (!dockAvailable || live === undefined) return null
      if (state.enabled !== true && !running && live.status !== 'cancelled' && live.status !== 'advice') return null

      // UI-19: one two-line shell for the running dock and every settled
      // banner. Icon, title colour and background change together, so a state
      // is never encoded by colour alone.
      const renderDockFrame = (kind, Icon, title, detail, trailing) => h('div', {
        className: kind === 'advice' || kind === 'blocker' ? 'dsh-adv-dock dsh-adv-advice-dock' : 'dsh-adv-dock',
        role: 'status',
        'data-state': kind,
      }, [
        h('span', { className: 'dsh-adv-dock-icon', key: 'icon' }, h(Icon)),
        h('div', { className: 'dsh-adv-dock-main', key: 'main' }, [
          h('div', { className: 'dsh-adv-dock-title', key: 'title' }, title),
          detail === undefined || detail === '' ? null : h('div', { className: 'dsh-adv-dock-meta', key: 'detail' }, detail),
        ]),
        trailing === undefined ? null : trailing,
      ])
      const closeDockButton = h('button', {
        key: 'x',
        type: 'button',
        className: 'dsh-adv-btn dsh-adv-ghost dsh-adv-icon dsh-adv-icon-sm dsh-adv-dock-close',
        'aria-label': copy.close,
        onClick: () => store.dismissNoConcerns(sessionId, live.updatedAt),
      }, '×')

      if (running) {
        const secs = typeof live.startedAt === 'number' ? Math.max(0, Math.floor((now - live.startedAt) / 1000)) : 0
        const head = waitingLabel(live.kind)
        const metaNodes = []
        const pushMeta = part => {
          if (metaNodes.length > 0) metaNodes.push(' · ')
          metaNodes.push(part)
        }
        if (typeof live.model === 'string' && live.model.length > 0) pushMeta(live.model)
        if (live.fallback === true) pushMeta(copy.fallbackSuffix.replace(/^\s*·\s*/, ''))
        if (live.restricted === true) pushMeta(copy.restrictedBadge)
        // One formatter for the dock and the in-flight card, so the two can
        // never describe the same call differently.
        const progressLine = formatLiveProgress(live)
        if (progressLine !== undefined) pushMeta(progressLine)
        // The ticking counters are visual only: both the elapsed span above and
        // this waited span are hidden from the live region, so only milestone
        // text changes (progress phase, >=35s timeout hint) are announced.
        if (secs >= 15) pushMeta(h('span', { key: 'waited', 'aria-hidden': 'true' }, `${copy.waitedPrefix} ${secs}s`))
        if (secs >= 35) pushMeta(copy.interruptHint(formatTimeout(state.timeoutSeconds)))
        return renderDockFrame('running', SpinnerGlyph, [
          h('span', { key: 'headline' }, head),
          secs > 0 ? h('span', { className: 'dsh-adv-dock-elapsed', key: 'elapsed', 'aria-hidden': 'true' }, `· ${secs}s`) : null,
        ], metaNodes.length === 0 ? undefined : metaNodes, h('button', {
          key: 'cancel',
          type: 'button',
          className: 'dsh-adv-btn dsh-adv-btn-sm dsh-adv-dock-cancel',
          title: copy.cancelAction,
          onClick: () => {
            void store.cancelReview(sessionId).catch(() => {})
          },
        }, copy.cancelAction))
      }

      // FEAT-1: the consultation was cancelled from here; say so briefly.
      if (live.status === 'cancelled' && typeof live.updatedAt === 'number'
        && live.updatedAt > store.getDismissedAt(sessionId)
        && Date.now() - live.updatedAt < 8_000) {
        return renderDockFrame('cancelled', NeutralGlyph, copy.cancelledHint, undefined, closeDockButton)
      }

      // A failed automatic review used to be completely invisible: the advisor
      // was simply absent from a turn. Surface it briefly instead.
      if (live.status === 'unavailable' && typeof live.updatedAt === 'number'
        && live.updatedAt > store.getDismissedAt(sessionId)
        && Date.now() - live.updatedAt < 20_000) {
        const detail = typeof live.summary === 'string' && live.summary.length > 0 ? live.summary : undefined
        return renderDockFrame('unavailable', AlertGlyph, copy.unavailableHint, detail, closeDockButton)
      }

      const dismissedAt = store.getDismissedAt(sessionId)
      if (live.status === 'no_concerns' && typeof live.updatedAt === 'number'
        && live.updatedAt > dismissedAt && Date.now() - live.updatedAt < 15_000) {
        const stepDetail = live.step === undefined ? undefined : `${copy.stepPrefix}${live.step}${copy.stepSuffix}`
        return renderDockFrame('no_concerns', SuccessGlyph, noConcernsLabel(live.kind), stepDetail, closeDockButton)
      }

      // NEXT-15: a fresh major/blocker advice banner lets the user adopt,
      // dismiss or follow up on that round right from the dock.
      const adviceSeverity = live.severity === 'blocker' ? 'blocker' : live.severity === 'major' ? 'major' : undefined
      const adviceRound = typeof live.round === 'number' ? live.round : undefined
      const liveStance = adviceRound === undefined ? undefined
        : (state.reviews?.recent ?? []).find(item => item.round === adviceRound)?.userAction
      if (adviceSeverity !== undefined && live.status === 'advice' && typeof live.updatedAt === 'number'
        && live.updatedAt > dismissedAt && Date.now() - live.updatedAt < 30_000 && liveStance === undefined) {
        const stateKey = adviceSeverity === 'blocker' ? 'blocker' : 'advice'
        const title = `${adviceSeverity === 'blocker' ? `[${copy.severityBlocker}] ` : ''}${copy.adviceBannerTitle}`
        const detail = typeof live.summary === 'string' && live.summary.length > 0 ? live.summary : undefined
        return renderDockFrame(stateKey, adviceSeverity === 'blocker' ? AlertGlyph : SparkGlyph, title, detail,
          h('span', { className: 'dsh-adv-dock-actions', key: 'a' }, [
            adviceRound !== undefined && typeof live.updatedAt === 'number'
              ? h('button', {
                  key: 'adopt',
                  type: 'button',
                  className: 'dsh-adv-btn dsh-adv-btn-sm dsh-adv-action-btn dsh-adv-dock-adopt',
                  'data-kind': 'adopt',
                  onClick: () => { void store.submitFeedback(sessionId, { round: adviceRound, action: 'adopt', ...(typeof live.summary === 'string' ? { excerpt: live.summary } : {}) }).catch(() => {}) },
                }, copy.adopt)
              : null,
            adviceRound !== undefined && typeof live.updatedAt === 'number'
              ? h('button', {
                  key: 'dismiss',
                  type: 'button',
                  className: 'dsh-adv-btn dsh-adv-btn-sm dsh-adv-action-btn dsh-adv-dock-dismiss',
                  'data-kind': 'dismiss',
                  onClick: () => { void store.submitFeedback(sessionId, { round: adviceRound, action: 'dismiss', ...(typeof live.summary === 'string' ? { excerpt: live.summary } : {}) }).catch(() => {}) },
                }, copy.ignore)
              : null,
            adviceRound !== undefined
              ? h('button', {
                  key: 'ask',
                  type: 'button',
                  className: 'dsh-adv-btn dsh-adv-btn-sm dsh-adv-action-btn dsh-adv-dock-ask',
                  onClick: () => store.openDialog(sessionId, null, { tab: 'chat', round: adviceRound, prefill: copy.chatPrefillRound(adviceRound) }),
                }, copy.askAdvisor)
              : null,
            h('button', {
              key: 'x',
              type: 'button',
              className: 'dsh-adv-btn dsh-adv-ghost dsh-adv-icon dsh-adv-icon-sm dsh-adv-dock-close',
              'aria-label': copy.close,
              onClick: () => store.dismissNoConcerns(sessionId, live.updatedAt),
            }, '×'),
          ]))
      }

      return null
    }

    function parseToolResultText(block) {
      if (!block || !Array.isArray(block.content)) return ''
      return block.content
        .map(part => (part?.type === 'text' ? String(part.text ?? '') : ''))
        .filter(Boolean)
        .join('\n')
    }

    /**
     * UI-25: parse the fixed `advisor so far:` usage line produced by
     * state.js usageLine(). Unknown shapes return undefined, so the caller
     * leaves the line verbatim (fallback to the raw tool output).
     */
    function parseAdvisorSpend(text) {
      const match = /^(\d+) call\(s\), ([\d.]+k?) in(?: \((\d+)% cached\))?, ([\d.]+k?) out(?:, ([\d.]+k?) thinking)?(?:, ([\d.]+)s)?(?:, ~(.+))?$/.exec(text)
      if (match === null) return undefined
      return {
        calls: Number(match[1]),
        input: match[2],
        ...(match[3] === undefined ? {} : { cachedPct: Number(match[3]) }),
        output: match[4],
        ...(match[5] === undefined ? {} : { thinking: match[5] }),
        ...(match[6] === undefined ? {} : { seconds: match[6] }),
        ...(match[7] === undefined ? {} : { cost: match[7] }),
      }
    }

    /**
     * UI-25: split the fixed protocol lines out of a settled consult_advisor
     * body. Only the three whitelist lines tools.js renders are recognized;
     * every other line (and any malformed protocol-looking line) stays
     * verbatim. With no recognized line the raw body is returned unchanged.
     */
    function splitAdvisorToolBody(raw) {
      if (typeof raw !== 'string' || raw.length === 0) return { text: raw ?? '', roundUsage: undefined, taskUsage: undefined }
      const lines = raw.split('\n')
      let end = lines.length - 1
      while (end >= 0 && lines[end].trim() === '') end--
      let roundUsage
      let taskUsage
      let recognized = false

      // tools.js appends the protocol footer in this order: note (which may
      // end in Severity), usage, spend. Walk backwards over optional blank
      // lines so only that trailing footer is recognized; any prose after or
      // between protocol-shaped lines stops the parse and keeps the body raw.
      if (end >= 0) {
        const spend = /^\s*advisor so far:\s*(.+?)\s*$/.exec(lines[end])
        if (spend !== null) {
          const parsed = parseAdvisorSpend(spend[1])
          if (parsed !== undefined) {
            taskUsage = parsed
            recognized = true
            end--
            while (end >= 0 && lines[end].trim() === '') end--
          }
        }
      }
      if (end >= 0) {
        const usage = /^\s*usage:\s*(\d+)\s+in\s*\/\s*(\d+)\s+out\s*$/.exec(lines[end])
        if (usage !== null) {
          roundUsage = { input: Number(usage[1]), output: Number(usage[2]) }
          recognized = true
          end--
          while (end >= 0 && lines[end].trim() === '') end--
        }
      }
      if (end >= 0) {
        const severity = /(?:^| · )Severity: (?:MINOR|MAJOR|BLOCKER) — .*$/.exec(lines[end])
        if (severity !== null) {
          const before = lines[end].slice(0, severity.index).replace(/\s+$/, '')
          recognized = true
          if (before.length > 0) lines[end] = before
          else end--
        }
      }
      if (!recognized) return { text: raw, roundUsage: undefined, taskUsage: undefined }
      while (end >= 0 && lines[end].trim() === '') end--
      return { text: lines.slice(0, end + 1).join('\n').trim(), roundUsage, taskUsage }
    }

    /** UI-25: localized text for the parsed task usage line. */
    function formatTaskSpend(usage) {
      const cached = usage.cachedPct === undefined ? '' : ' (' + usage.cachedPct + '% ' + copy.spendCached + ')'
      const thinking = usage.thinking === undefined ? '' : ' · ' + copy.spendThinking + ' ' + usage.thinking
      const elapsed = usage.seconds === undefined ? '' : ' · ' + copy.spendElapsed + ' ' + usage.seconds + 's'
      const cost = usage.cost === undefined ? '' : ' · ~' + usage.cost
      return usage.calls + ' ' + copy.spendCalls + ' · ' + copy.spendInput + ' ' + usage.input + cached + ' · ' + copy.spendOutput + ' ' + usage.output + thinking + elapsed + cost
    }

    function AdvisorToolView({ store, ctx, sessionId, block, useDisclosure }) {
      const done = block !== undefined && block !== null && 'kind' in block
      const running = !done
      // Only the in-flight card needs live status: every settled card used to
      // keep its own timer and SSE stream alive for the life of the page.
      const state = useAdvisorSession(store, ctx, sessionId, { poll: running, events: running, full: running })
      const disclosure = typeof useDisclosure === 'function' ? useDisclosure() : { expanded: false, toggle: () => {} }
      const startedAtRef = useRef(Date.now())
      const [now, setNow] = useState(() => Date.now())
      // Every hook runs before the early return below (Rules of Hooks): a card
      // transitions from running to settled within the same component instance.
      const [cardBusy, setCardBusy] = useState(false)

      useEffect(() => {
        if (!running) return
        const id = window.setInterval(() => setNow(Date.now()), 1000)
        return () => window.clearInterval(id)
      }, [running])

      const question = !done
        ? (typeof block?.args?.text === 'function' ? (block.args.text('question') ?? '') : '')
        : (() => {
            try {
              const parsed = JSON.parse(block?.call?.argsRaw ?? '{}')
              return typeof parsed.question === 'string' ? parsed.question : ''
            } catch {
              return ''
            }
          })()

      const modelName = resolveDisplayName(state) ?? state?.selection?.model ?? ''
      if (running) {
        const startedAt = state?.live?.status === 'running' && typeof state.live.startedAt === 'number'
          ? state.live.startedAt
          : startedAtRef.current
        const secs = Math.max(0, Math.floor((now - startedAt) / 1000))
        const parts = [modelName, question].filter(Boolean)
        const progressLine = formatLiveProgress(state?.live)
        if (progressLine !== undefined) parts.push(progressLine)
        if (secs >= 15) parts.push(`${copy.waitedPrefix} ${secs}s`)
        if (secs >= 35) parts.push(copy.interruptHint(formatTimeout(state?.timeoutSeconds)))
        return h('div', { className: 'dsh-adv-tool', 'data-state': 'running', 'aria-busy': true }, [
          h('div', { className: 'dsh-adv-tool-head', key: 'head' }, [
            h(SpinnerGlyph, { key: 'spinner' }),
            h('span', { className: 'dsh-adv-tool-title', key: 't' }, copy.toolTitle),
            h('span', { className: 'dsh-adv-tool-badge', key: 'b' }, copy.toolBadgeRunning),
            h('span', { className: 'dsh-adv-tool-meta', key: 'm' }, parts.join(' · ')),
          ]),
          h('div', { className: 'dsh-adv-tool-loading', key: 'loading' }, [
            h('span', { className: 'dsh-adv-tool-loading-text', key: 'l', role: 'status' }, copy.toolLoading),
            h('div', { className: 'dsh-adv-tool-skeleton', key: 's', 'aria-hidden': true }, [
              h('span', { className: 'dsh-adv-tool-skeleton-line', key: 'a' }),
              h('span', { className: 'dsh-adv-tool-skeleton-line', key: 'b', 'data-width': 'medium' }),
              h('span', { className: 'dsh-adv-tool-skeleton-line', key: 'c', 'data-width': 'short' }),
            ]),
          ]),
        ])
      }

      const rawOut = parseToolResultText(block)
      const lines = rawOut.split('\n')
      const firstLine = lines[0] ?? ''
      const bodyText = firstLine.startsWith('Advisor · ')
        ? lines.slice(1).join('\n').trim()
        : rawOut.trim()
      const parsedBody = splitAdvisorToolBody(bodyText)
      const headerLabel = firstLine.startsWith('Advisor · ')
        ? firstLine.replace(/^Advisor · /, '').replace(/ · (?:BLOCKER|MAJOR|MINOR|NONE)\s*$/i, '')
        : modelName
      // NEXT-15: the settled card can carry adopt / dismiss / ask actions for
      // the round named in its first line (running or errored cards cannot).
      const roundMatch = firstLine.match(/·\s*round\s+(\d+)\b/i)
      const cardRound = roundMatch === null ? undefined : Number(roundMatch[1])
      const errored = block?.isError === true || /^Advisor unavailable:|^Advisor consultation was (cancelled|interrupted)/i.test(bodyText)
      const recentReviews = state?.reviews?.recent ?? []
      const cardReview = cardRound === undefined ? undefined : recentReviews.find(item => item.round === cardRound)
      const cardStance = cardRound === undefined || bodyText.length === 0 || errored ? undefined : cardReview?.userAction
      const cardCanAct = cardRound !== undefined && cardRound > 0 && bodyText.length > 0 && !errored
      const severityMatch = firstLine.match(/·\s*(BLOCKER|MAJOR|MINOR|NONE)\b/i)
      const headerSeverity = severityMatch !== null ? severityMatch[1].toLowerCase() : undefined
      const rawSeverity = cardReview === undefined
        ? headerSeverity
        : (cardReview.noConcerns === true ? 'none' : (cardReview.severity ?? headerSeverity))
      const cardSeverity = rawSeverity === 'blocker' || rawSeverity === 'major' || rawSeverity === 'minor' || rawSeverity === 'none'
        ? rawSeverity
        : undefined
      const cancelled = /^Advisor consultation was cancelled/i.test(bodyText)
      const interrupted = /^Advisor consultation was interrupted/i.test(bodyText)
      const unavailable = errored && !cancelled && !interrupted
      const cardState = unavailable ? 'unavailable' : cancelled ? 'cancelled' : interrupted ? 'interrupted' : (cardSeverity ?? 'done')
      const cardBadge = cancelled
        ? copy.toolBadgeCancelled
        : interrupted
          ? copy.toolBadgeInterrupted
          : unavailable
            ? copy.toolBadgeUnavailable
            : cardSeverity === 'blocker'
              ? copy.severityBlocker
              : cardSeverity === 'major'
                ? copy.severityMajor
                : cardSeverity === 'minor'
                  ? copy.severityMinor
                  : cardSeverity === 'none'
                    ? copy.toolBadgeNone
                    : copy.toolBadgeDone

      return h('div', { className: 'dsh-adv-tool', 'data-state': cardState }, [
        h('button', {
          key: 'head',
          type: 'button',
          className: 'dsh-adv-tool-head',
          'aria-expanded': disclosure.expanded === true,
          onClick: () => disclosure.toggle?.(),
        }, [
          h(AdvisorGlyph, { key: 'g' }),
          h('span', { className: 'dsh-adv-tool-title', key: 't' }, copy.toolTitle),
          h('span', { className: 'dsh-adv-tool-badge', key: 'b' }, cardBadge),
          h('span', { className: 'dsh-adv-tool-meta', key: 'm' },
            [headerLabel, question].filter(Boolean).join(' · ')),
          h(ChevronRight, {
            key: 'c',
            className: 'dsh-adv-tool-chev',
            style: { transform: disclosure.expanded ? 'rotate(90deg)' : 'none' },
          }),
        ]),
        disclosure.expanded
          ? h('div', { className: 'dsh-adv-tool-body', key: 'body' }, [
              question
                ? h('div', { key: 'q' }, [
                    h('div', { className: 'dsh-adv-tool-sec', key: 'ql' }, copy.toolExpandedInput),
                    h('pre', { className: 'dsh-adv-tool-pre', key: 'qt' }, question),
                  ])
                : null,
              bodyText
                ? h('div', { key: 'a' }, [
                    h('div', { className: 'dsh-adv-tool-sec', key: 'al' }, copy.toolExpandedOutput),
                    parsedBody.text
                      ? h('pre', { className: 'dsh-adv-tool-pre', key: 'at' }, parsedBody.text)
                      : null,
                    parsedBody.roundUsage
                      ? h('div', { className: 'dsh-adv-tool-usage', key: 'ru' },
                          `${copy.toolRoundUsage}: ${copy.spendInput} ${parsedBody.roundUsage.input} · ${copy.spendOutput} ${parsedBody.roundUsage.output}`)
                      : null,
                    parsedBody.taskUsage
                      ? h('div', { className: 'dsh-adv-tool-usage', key: 'tu' },
                          `${copy.spendLabel}: ${formatTaskSpend(parsedBody.taskUsage)}`)
                      : null,
                  ])
                : null,
            ])
          : null,
        cardCanAct
          ? h('div', { className: 'dsh-adv-tool-actions', key: 'actions' }, [
              cardStance === 'adopted'
                ? h('span', { className: 'dsh-adv-action-done', key: 'done' }, copy.adoptedBadge)
                : h('button', {
                    key: 'adopt',
                    type: 'button',
                    className: 'dsh-adv-btn dsh-adv-btn-sm dsh-adv-action-btn dsh-adv-feedback-btn',
                    'data-kind': 'adopt',
                    'data-round': cardRound,
                    disabled: cardBusy || cardStance !== undefined,
                    title: copy.adoptHint,
                    onClick: async () => {
                      setCardBusy(true)
                      try {
                        await store.submitFeedback(sessionId, { round: cardRound, action: 'adopt', excerpt: cardReview?.summary ?? question })
                      } catch {}
                      setCardBusy(false)
                    },
                  }, copy.adopt),
              cardStance === 'dismissed'
                ? h('span', { className: 'dsh-adv-action-done', key: 'done' }, copy.dismissedBadge)
                : h('button', {
                    key: 'dismiss',
                    type: 'button',
                    className: 'dsh-adv-btn dsh-adv-btn-sm dsh-adv-action-btn dsh-adv-feedback-btn',
                    'data-kind': 'dismiss',
                    'data-round': cardRound,
                    disabled: cardBusy || cardStance !== undefined,
                    title: copy.ignoreHint,
                    onClick: async () => {
                      setCardBusy(true)
                      try {
                        await store.submitFeedback(sessionId, { round: cardRound, action: 'dismiss', excerpt: cardReview?.summary ?? question })
                      } catch {}
                      setCardBusy(false)
                    },
                  }, copy.ignore),
              h('button', {
                key: 'ask',
                type: 'button',
                className: 'dsh-adv-btn dsh-adv-btn-sm dsh-adv-action-btn dsh-adv-followup-btn',
                'data-round': cardRound,
                title: copy.askHint,
                onClick: () => store.openDialog(sessionId, null, { tab: 'chat', round: cardRound, prefill: copy.chatPrefillRound(cardRound) }),
              }, copy.askAdvisor),
            ])
          : null,
      ])
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        const store = createStore(ctx)
        // A small inspection seam for the Host plugin test harness; the browser
        // does not read it, and nothing in the UI depends on it.
        window.__dshAdvisorStore = store
        ctx.effect(() => store.ensureStyle(), 'advisor-mode: styles')
        // Timers, streams and the session-list subscription all live on the
        // store now, so one cleanup owns them.
        ctx.effect(() => () => store.dispose(), 'advisor-mode: store')
        // The store already adopted the DSH interface language and subscribed to
        // it when it was created; a second subscription here only duplicated the
        // re-render and could leave a listener behind.

        // Listen for preset and main-model changes directly so the hero, the
        // model menu and the "same model" hint react at once. Neither change
        // needs the model directory: the lite payload already carries them.
        try {
          const remote = ctx.get?.('remote')
          if (remote?.$on) {
            const refresh = (...args) => {
              const sessionId = args.find(value => typeof value === 'string' && value.length > 0)
              if (sessionId === undefined) return
              void store.load(sessionId, false, false).catch(() => {})
            }
            ctx.effect(() => remote.$on('agent-preset/selected', refresh), 'advisor-mode: preset listener')
            // A main-model switch decides whether the advisor still offers a
            // second opinion. DSH 0.3 does not forward `model/selection` to the
            // browser, so the Host half pushes a stream event for it; this
            // listener is the direct path for a Host that starts forwarding it.
            ctx.effect(() => remote.$on('model/selection', refresh), 'advisor-mode: model listener')
          }
        } catch {}

        // 1) Before conversation (home / blank session): beside the mode selector.
        ctx.slots.inject('conversation.hero.options', () => ctx.slots.register({
          name: 'conversation.hero.options',
          id: 'advisor-hero-seat',
          order: 10,
          inject: sessionId => ({ sessionId }),
        }, props => h(React.Fragment, null,
          h(AdvisorPill, { store, ctx, sessionId: props.sessionId, placement: 'hero' }),
          h(AdvisorDialogHost, { store, ctx, hostId: `hero:${props.sessionId ?? ''}` }),
        )))

        // 2) Inside the composer's bottom-right model selector (both before & during).
        ctx.slots.inject('conversation.input.model.options', () => ctx.slots.register({
          name: 'conversation.input.model.options',
          id: 'advisor-model-option',
          order: 20,
          inject: sessionId => ({ sessionId }),
        }, props => h(AdvisorModelMenuOption, {
          store,
          ctx,
          sessionId: props.sessionId,
          locked: props.locked,
          dismiss: props.dismiss,
        })))

        // 3) During conversation: pinned in the session header beside the mode badge.
        ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
          name: 'conversation.session.header.actions',
          id: 'advisor-model-seat',
          order: -20,
          inject: sessionId => ({ sessionId }),
        }, props => h(React.Fragment, null,
          // children[0] stays the pill: the widget contract other code (and the
          // tests) relies on.
          h(AdvisorPill, { store, ctx, sessionId: props.sessionId, placement: 'header' }),
          h(AdvisorReviewButton, { store, ctx, sessionId: props.sessionId }),
          h(AdvisorDialogHost, { store, ctx, hostId: `header:${props.sessionId ?? ''}` }),
        )))

        // 4) Live consultation / periodic review dock in the composer stack
        // above the input card (same zone as the GoalBar / Todo cards).
        ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
          name: 'conversation.input.dock',
          id: 'advisor-live-dock',
          order: 30,
          inject: sessionId => ({ sessionId }),
        }, props => h(React.Fragment, null,
          h(AdvisorLiveDock, { store, ctx, sessionId: props.sessionId }),
          h(AdvisorDialogHost, { store, ctx, hostId: `dock:${props.sessionId ?? ''}` }),
        )))

        // 5) Custom transcript row for `consult_advisor` tool calls (live timer + expandable advice).
        ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
          name: 'tool.call.toolview',
          key: 'consult_advisor',
          inject: sessionId => ({ sessionId }),
        }, props => h(AdvisorToolView, {
          store,
          ctx,
          sessionId: props.sessionId,
          block: props.block,
          useDisclosure: props.useDisclosure,
        })))

        // 6) /advisor slash command (works both before and during conversation).
        ctx.inject(['commandUi'], (scope) => {
          const commandUi = scope.get('commandUi')
          if (commandUi === undefined) return
          scope.effect(() => commandUi.register({
            name: 'advisor',
            label: () => copy.cmdLabel,
            description: () => copy.cmdDesc,
            icon: AdvisorGlyph,
            available: (session) => {
              const sid = session?.sessionId
              const status = store.sessionStatus(sid)
              return status.available === true || status.active === true
            },
            ui: {
              kind: 'popupSelect',
              searchMode: 'fuzzy-label',
              searchLabels: () => ({
                placeholder: copy.searchPlaceholder,
                empty: copy.empty,
                noResults: copy.noMatch,
              }),
              options: async (session) => {
                const sid = session?.sessionId
                const st = await store.load(sid, false)
                const cur = st.selection
                const runningReview = st.live?.status === 'running'
                const enabledNow = typeof st.enabled === 'boolean' ? st.enabled === true : store.sessionStatus(sid).enabled === true
                const rows = [
                  {
                    id: '__open_dialog__',
                    label: copy.cmdAdvanced,
                    detail: copy.cmdAdvancedDetail,
                  },
                  // v1.1.0: one-click enable/disable in any available preset.
                  ...(enabledNow
                    ? [{ id: '__disable__', label: copy.cmdDisable, detail: copy.cmdDisableDetail }]
                    : [{ id: '__enable__', label: copy.cmdEnable, detail: copy.cmdEnableDetail }]),
                  // FEAT-1: the dock's two actions are reachable from the command.
                  ...(!enabledNow || st.isBlank === true || cur === null || cur === undefined || runningReview
                    ? []
                    : [{ id: '__review_now__', label: copy.reviewNow, detail: copy.reviewNowHint }]),
                  ...(runningReview ? [{ id: '__cancel_review__', label: copy.cancelAction, detail: copy.cancelRunningHint }] : []),
                  {
                    id: '__none__',
                    label: copy.noneRow,
                    detail: copy.noneDesc,
                    ...(enabledNow && cur === null ? { active: true } : {}),
                  },
                ]
                const modelRows = []
                for (const p of st.providers ?? []) {
                  if (p.error !== undefined) continue
                  const gLabel = p.name ?? p.provider
                  for (const m of p.models ?? []) {
                    const active = cur !== null && cur !== undefined
                      && cur.provider === p.provider && cur.model === m.model
                    modelRows.push({
                      id: `${p.provider}/${m.model}`,
                      label: m.name ?? m.model,
                      group: { name: p.provider, label: gLabel },
                      ...(active ? { active: true } : {}),
                    })
                  }
                }
                return [...rows, ...modelRows]
              },
              onSelect: async (option, session) => {
                const sid = session?.sessionId
                if (option.id === '__open_dialog__') {
                  store.openDialog(sid, null)
                  return
                }
                if (option.id === '__review_now__') {
                  await store.triggerReview(sid)
                  return
                }
                if (option.id === '__cancel_review__') {
                  await store.cancelReview(sid)
                  return
                }
                const st = store.sessionStatus(sid)
                const scopeKind = st.isBlank ? 'global' : 'session'
                // v1.1.0: enabling/disabling through /advisor targets this
                // conversation (a blank session has its own id too), never the
                // global default for new chats.
                const toggleScope = typeof sid === 'string' && sid.length > 0 ? 'session' : 'global'
                if (option.id === '__enable__') {
                  await store.update(sid, { enabled: true, scope: toggleScope })
                  return
                }
                if (option.id === '__disable__') {
                  await store.update(sid, { enabled: false, scope: toggleScope })
                  return
                }
                if (option.id === '__none__') {
                  await store.update(sid, { clear: true, scope: scopeKind })
                  return
                }
                const slash = option.id.indexOf('/')
                if (slash <= 0) return
                const provider = option.id.slice(0, slash)
                const model = option.id.slice(slash + 1)
                let defaultEffort
                for (const p of st.providers ?? []) {
                  if (p.provider !== provider) continue
                  const hit = (p.models ?? []).find(m => m.model === model)
                  if (hit?.defaultEffort) defaultEffort = hit.defaultEffort
                }
                // v1.1.0: picking a model enables THIS conversation. On a
                // blank conversation the model still saves as the global
                // preference (scopeKind) while the enable switch applies to
                // this conversation's own session id.
                if (st.enabled !== true && st.hostMounted === true && typeof sid === 'string' && sid.length > 0) {
                  await store.update(sid, {
                    provider,
                    model,
                    ...(defaultEffort ? { reasoningEffort: defaultEffort } : {}),
                    scope: scopeKind,
                  })
                  await store.update(sid, { enabled: true, scope: 'session' })
                  return
                }
                await store.update(sid, {
                  provider,
                  model,
                  ...(defaultEffort ? { reasoningEffort: defaultEffort } : {}),
                  ...(st.enabled === true ? {} : { enabled: true }),
                  scope: scopeKind,
                })
              },
            },
          }), 'advisor-mode: /advisor command')
        })
      },
    }
  },
})
