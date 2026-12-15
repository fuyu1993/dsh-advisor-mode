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
 *   5. `conversation.composer.dock` — live status bar when an advisor call or
 *      periodic review is running (or just completed silently).
 */
window.__ModuleLoader__.load({
  id: '@fuyu1993/dsh-advisor-mode',
  factory(require) {
    const React = require('react')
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
          noneDesc: '不自动或主动调用顾问，仅保留标准模式能力',
          title: '顾问设置',
          detail: '主模型在关键节点把完整对话（含工具结果和图片）交给所选顾问模型审阅；若选择自定义 Provider 或第三方模型，内容将发送给对应服务商。顾问只返回建议，不能读写文件或执行命令。',
          scopeBefore: '对话前 · 将保存为所有新顾问对话的默认配置',
          scopeDuring: '对话中 · 默认仅应用于当前对话',
          alsoDefault: '同时设为新对话默认',
          interventionLabel: '介入方式',
          onDemand: '按需咨询',
          onDemandHint: '主模型在动手前、卡住时、换方案前、交付前主动咨询',
          proactive: '定期审阅',
          proactiveHint: '隐藏工具，系统按步数自动巡检并在交付前复核',
          hybrid: '混合',
          hybridHint: '保留 consult_advisor 随时主动求助，同时按步数兜底巡检；只读探索权重低，写文件与连续报错会更快触发',
          intervalLabel: '巡检间隔',
          stepsUnit: '步',
          searchPlaceholder: '搜索模型或提供方…',
          loading: '正在读取模型目录…',
          empty: '没有可用的模型路由。',
          noMatch: '没有匹配的模型。',
          error: '操作失败',
          refresh: '刷新模型',
          close: '关闭',
          effortLabel: '推理强度',
          effortDefault: '默认',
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
          intervalCustom: '当前',
          intervalApply: '应用',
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
          stepPrefix: '第',
          stepSuffix: '步',
          toolTitle: '咨询顾问',
          toolExpandedInput: '咨询问题',
          toolExpandedOutput: '顾问建议',
      },
      en: {
          pick: 'Choose advisor',
          seat: 'Advisor',
          noneShort: 'None',
          noneRow: 'None (disable advisor)',
          noneDesc: 'Keep Standard capabilities without calling an advisor model',
          title: 'Advisor settings',
          detail: 'The main model sends the full conversation (including tool results and images) to this model at key moments; custom providers or third-party models receive those contents. The advisor returns advice only and cannot act.',
          scopeBefore: 'Before conversation · saved as the default for new Advisor chats',
          scopeDuring: 'In conversation · applies to this chat only by default',
          alsoDefault: 'Also set as default for new chats',
          interventionLabel: 'Intervention',
          onDemand: 'On demand',
          onDemandHint: 'Main model calls consult_advisor at key checkpoints',
          proactive: 'Periodic review',
          proactiveHint: 'Hides the tool; runtime inspects on a weighted step count and before completion',
          hybrid: 'Hybrid',
          hybridHint: 'Keeps consult_advisor for on-demand help AND runs a periodic backstop; reads cost less, writes and repeated failures trigger sooner',
          intervalLabel: 'Every',
          stepsUnit: 'steps',
          searchPlaceholder: 'Search models or providers…',
          loading: 'Loading model directory…',
          empty: 'No model routes are available.',
          noMatch: 'No matching models.',
          error: 'Action failed',
          refresh: 'Refresh',
          close: 'Close',
          effortLabel: 'Effort',
          effortDefault: 'default',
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
          intervalCustom: 'current',
          intervalApply: 'Apply',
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
          stepPrefix: 'step ',
          stepSuffix: '',
          toolTitle: 'Consulting advisor',
          toolExpandedInput: 'Question',
          toolExpandedOutput: 'Advice',
      },
    }
    let copy = copies[browserZh ? 'zh' : 'en']

    const INTERVAL_OPTIONS = [5, 10, 15, 20]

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
      .dsh-adv-pill{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.28));background:var(--dsw-alias-bg-overlay,transparent);color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:12px;line-height:1;cursor:pointer;white-space:nowrap;max-width:240px;transition:background-color .12s,border-color .12s}
      .dsh-adv-pill:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12))}
      .dsh-adv-pill:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#2ea8fb);outline-offset:2px}
      .dsh-adv-pill[data-empty=true]{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary,#2ea8fb) 45%,var(--dsw-alias-border-l2,rgba(127,127,127,.28)));color:var(--dsw-alias-state-business-primary,#2ea8fb)}
      .dsh-adv-pill[data-running=true]{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary,#2ea8fb) 55%,transparent)}
      .dsh-adv-pill-name{overflow:hidden;text-overflow:ellipsis}
      .dsh-adv-pill-tag{font-size:10px;padding:1px 5px;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#2ea8fb) 14%,transparent);color:var(--dsw-alias-state-business-primary,#2ea8fb);flex:none}
      .dsh-adv-dot{width:6px;height:6px;border-radius:999px;background:var(--dsw-alias-state-business-primary,#2ea8fb);flex:none;animation:dsh-adv-pulse 1.2s ease-in-out infinite}
      @keyframes dsh-adv-pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.35;transform:scale(.82)}}

      .dsh-adv-menu-cell{box-sizing:border-box;border-radius:var(--dsw-radius-md,8px);width:auto;min-width:100%;height:34px;color:var(--dsw-alias-label-primary,inherit);cursor:pointer;text-align:left;background:0 0;border:none;outline:none;align-items:center;gap:6px;padding:0 8px;font:inherit;font-size:13px;line-height:20px;display:flex}
      .dsh-adv-menu-cell:hover,.dsh-adv-menu-cell:focus-visible{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12))}
      .dsh-adv-menu-cell:disabled{opacity:.5;cursor:default}
      .dsh-adv-menu-label{white-space:nowrap;flex:none}
      .dsh-adv-menu-val{text-overflow:ellipsis;white-space:nowrap;text-align:right;min-width:0;color:var(--dsw-alias-label-tertiary,#888);flex:auto;overflow:hidden;font-size:12px}
      .dsh-adv-menu-chev{width:12px;height:12px;color:var(--dsw-alias-menu-icon,var(--dsw-alias-label-tertiary,#888));flex:none}

      .dsh-adv-dock{display:flex;align-items:center;gap:8px;padding:6px 12px;margin-bottom:6px;border-radius:10px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.22));background:var(--dsw-alias-bg-module-platform,rgba(127,127,127,.06));font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#666)}
      .dsh-adv-dock-text{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .dsh-adv-dock-close{border:0;background:transparent;color:inherit;cursor:pointer;font-size:14px;padding:0 4px;border-radius:6px;opacity:.75}
      .dsh-adv-dock-close:hover{opacity:1;background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12))}
      .dsh-adv-dock-cancel{border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.3));background:transparent;color:inherit;border-radius:7px;padding:1px 8px;font:inherit;font-size:11px;cursor:pointer;flex:none}
      .dsh-adv-dock-cancel:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12))}
      .dsh-adv-dock[data-state=cancelled]{border-color:var(--dsw-alias-border-l2,rgba(127,127,127,.22));color:var(--dsw-alias-label-tertiary,#888)}
      .dsh-adv-review-now{flex:none}

      .dsh-adv-overlay{position:fixed;inset:0;z-index:9999;display:grid;place-items:center;background:rgba(0,0,0,.38);padding:16px}
      .dsh-adv-dialog{width:min(520px,calc(100vw - 32px));max-height:min(82vh,680px);display:flex;flex-direction:column;overflow:hidden;border-radius:16px;background:var(--dsw-alias-bg-module-platform,#fff);color:var(--dsw-alias-label-primary,#111);box-shadow:0 24px 64px rgba(0,0,0,.32);border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.22))}
      .dsh-adv-head{display:flex;align-items:flex-start;gap:12px;padding:18px 20px 12px;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.12))}
      .dsh-adv-head h2{margin:0;font-size:16px;font-weight:600;line-height:22px}
      .dsh-adv-head p{margin:4px 0 0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#666)}
      .dsh-adv-close{margin-left:auto;border:0;background:transparent;color:var(--dsw-alias-label-secondary,#666);font-size:18px;line-height:24px;cursor:pointer;border-radius:8px;padding:0 6px}
      .dsh-adv-close:hover,.dsh-adv-close:focus-visible{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12));outline:none}

      .dsh-adv-controls{padding:12px 20px;display:flex;flex-direction:column;gap:10px;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.12));background:var(--dsw-alias-bg-base,transparent)}
      .dsh-adv-scope{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:12px;color:var(--dsw-alias-label-secondary,#666)}
      .dsh-adv-scope-actions{display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap}
      .dsh-adv-checklabel{display:inline-flex;align-items:center;gap:6px;cursor:pointer;color:var(--dsw-alias-label-primary,inherit);user-select:none}
      .dsh-adv-seg-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
      .dsh-adv-seg-title{font-size:12px;color:var(--dsw-alias-label-secondary,#666);min-width:56px}
      .dsh-adv-seg{display:inline-flex;padding:2px;border-radius:9px;background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.1));gap:2px}
      .dsh-adv-seg-btn{border:0;background:transparent;color:var(--dsw-alias-label-secondary,#666);border-radius:7px;padding:4px 10px;font:inherit;font-size:12px;cursor:pointer;transition:background-color .12s,color .12s}
      .dsh-adv-seg-btn[aria-pressed=true]{background:var(--dsw-alias-bg-module-platform,#fff);color:var(--dsw-alias-label-primary,#111);font-weight:600;box-shadow:0 1px 3px rgba(0,0,0,.12)}
      .dsh-adv-hint{font-size:11px;color:var(--dsw-alias-label-tertiary,#888);line-height:16px}
      .dsh-adv-intervals{display:inline-flex;align-items:center;gap:4px;flex-wrap:wrap}
      .dsh-adv-int-btn{border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.25));background:transparent;color:inherit;border-radius:7px;padding:2px 8px;font:inherit;font-size:11px;cursor:pointer}
      .dsh-adv-int-btn[aria-pressed=true]{border-color:var(--dsw-alias-state-business-primary,#2ea8fb);color:var(--dsw-alias-state-business-primary,#2ea8fb);background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#2ea8fb) 10%,transparent);font-weight:600}
      .dsh-adv-int-input{width:52px;box-sizing:border-box;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.25));background:var(--dsw-alias-bg-base,transparent);color:inherit;border-radius:7px;padding:2px 6px;font:inherit;font-size:11px;outline:none;text-align:center}
      .dsh-adv-int-input:focus{border-color:var(--dsw-alias-state-business-primary,#2ea8fb)}
      .dsh-adv-guidelines-area{width:100%;box-sizing:border-box;min-height:52px;max-height:100px;margin-top:4px;resize:vertical;border-radius:8px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.25));background:var(--dsw-alias-bg-base,transparent);color:inherit;padding:6px 8px;font:inherit;font-size:12px;line-height:17px;outline:none}
      .dsh-adv-guidelines-area:focus{border-color:var(--dsw-alias-state-business-primary,#2ea8fb)}
      .dsh-adv-guidelines{display:flex;flex-direction:column;gap:4px}
      .dsh-adv-guidelines-foot{display:flex;justify-content:flex-end;margin-top:4px}
      .dsh-adv-chips{display:flex;align-items:center;gap:4px;flex-wrap:wrap;margin-top:2px}
      .dsh-adv-chips-label{font-size:11px;color:var(--dsw-alias-label-tertiary,#888);margin-right:2px}
      .dsh-adv-chip{cursor:pointer}

      .dsh-adv-search-wrap{padding:10px 20px 6px}
      .dsh-adv-search{width:100%;box-sizing:border-box;border-radius:9px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.25));background:var(--dsw-alias-bg-base,transparent);color:inherit;padding:7px 10px;font:inherit;font-size:13px;outline:none}
      .dsh-adv-search:focus{border-color:var(--dsw-alias-state-business-primary,#2ea8fb)}

      .dsh-adv-list{flex:1;overflow:auto;padding:4px 0 8px}
      .dsh-adv-status{padding:10px 20px;font-size:12px;color:var(--dsw-alias-label-secondary,#666)}
      .dsh-adv-error{padding:6px 20px;font-size:12px;color:var(--dsw-alias-state-error-primary,#d33)}
      .dsh-adv-group{padding:4px 0 6px}
      .dsh-adv-group h3{margin:0;padding:6px 20px 4px;font-size:11px;font-weight:600;letter-spacing:.02em;text-transform:uppercase;color:var(--dsw-alias-label-tertiary,#888)}
      .dsh-adv-row{display:flex;align-items:center;gap:10px;width:100%;border:0;background:transparent;color:inherit;text-align:left;padding:8px 20px;font:inherit;font-size:13px;line-height:18px;cursor:pointer}
      .dsh-adv-row:hover,.dsh-adv-row:focus-visible{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.1));outline:none}
      .dsh-adv-row[aria-current=true]{background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#2ea8fb) 7%,transparent)}
      .dsh-adv-row[data-active=true]{background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#2ea8fb) 13%,transparent)}
      .dsh-adv-reset{padding:2px 8px;font-size:11px}
      .dsh-adv-recent{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary,#888)}
      .dsh-adv-recent summary{cursor:pointer;user-select:none}
      .dsh-adv-recent-item{padding:2px 0;color:var(--dsw-alias-label-secondary,#666);white-space:normal;word-break:break-word}
      .dsh-adv-recent-entry{padding:2px 0;color:var(--dsw-alias-label-secondary,#666)}
      .dsh-adv-recent-entry summary{cursor:pointer;user-select:none}
      .dsh-adv-recent-meta{padding:2px 0 0 10px;color:var(--dsw-alias-label-tertiary,#888);font-size:10px}
      .dsh-adv-recent-body{padding:4px 0 4px 10px;color:var(--dsw-alias-label-secondary,#666);white-space:pre-wrap;word-break:break-word;max-height:220px;overflow:auto}
      .dsh-adv-requirements-list{padding:2px 0;max-height:160px;overflow:auto}
      .dsh-adv-row-main{display:flex;flex-direction:column;min-width:0;flex:1}
      .dsh-adv-row-top{display:flex;align-items:center;gap:6px;min-width:0}
      .dsh-adv-row-name{font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .dsh-adv-row[aria-current=true] .dsh-adv-row-name{font-weight:600}
      .dsh-adv-badge{font-size:10px;padding:1px 5px;border-radius:5px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.25));color:var(--dsw-alias-label-secondary,#666);flex:none}
      .dsh-adv-badge[data-warn=true]{border-color:color-mix(in srgb,var(--dsw-alias-state-warning-primary,#b45309) 45%,transparent);color:var(--dsw-alias-state-warning-primary,#b45309)}
      .dsh-adv-tool{margin:2px 0;border-radius:10px;border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.18));background:var(--dsw-alias-bg-module-platform,transparent);font-size:12px;line-height:18px}
      .dsh-adv-tool-head{display:flex;align-items:center;gap:8px;width:100%;border:0;background:transparent;color:inherit;text-align:left;padding:7px 11px;font:inherit;cursor:pointer;border-radius:10px}
      .dsh-adv-tool-head:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.08))}
      .dsh-adv-tool-title{font-weight:600;color:var(--dsw-alias-label-primary,inherit);flex:none}
      .dsh-adv-tool-meta{color:var(--dsw-alias-label-secondary,#666);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;min-width:0}
      .dsh-adv-tool-body{padding:8px 12px 10px;border-top:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.12));display:flex;flex-direction:column;gap:8px}
      .dsh-adv-tool-sec{font-size:11px;font-weight:600;color:var(--dsw-alias-label-tertiary,#888);margin-bottom:2px}
      .dsh-adv-tool-pre{margin:0;white-space:pre-wrap;word-break:break-word;font-size:12px;line-height:19px;color:var(--dsw-alias-label-primary,inherit)}
      .dsh-adv-id{font-size:11px;color:var(--dsw-alias-label-tertiary,#888);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .dsh-adv-check{margin-left:auto;color:var(--dsw-alias-state-business-primary,#2ea8fb);font-size:13px;font-weight:700;flex:none}
      .dsh-adv-spend{font-size:11px;color:var(--dsw-alias-label-tertiary,#888);line-height:16px}
      .dsh-adv-warn{font-size:11px;line-height:16px;color:var(--dsw-alias-state-warning-primary,#b45309)}
      .dsh-adv-dock[data-state=unavailable]{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d33) 40%,transparent);color:var(--dsw-alias-state-error-primary,#d33)}
      .dsh-adv-efforts{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:4px 20px 8px 20px}
      .dsh-adv-efforts-lbl{font-size:11px;color:var(--dsw-alias-label-tertiary,#888)}
      .dsh-adv-effort-btn{border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.25));background:transparent;color:inherit;border-radius:999px;padding:2px 9px;font:inherit;font-size:11px;cursor:pointer}
      .dsh-adv-effort-btn[aria-pressed=true]{border-color:var(--dsw-alias-state-business-primary,#2ea8fb);color:var(--dsw-alias-state-business-primary,#2ea8fb);background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#2ea8fb) 12%,transparent);font-weight:600}

      .dsh-adv-foot{display:flex;align-items:center;justify-content:flex-end;gap:8px;padding:10px 20px 14px;border-top:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.12))}
      .dsh-adv-btn{border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.3));background:transparent;color:inherit;border-radius:9px;padding:6px 12px;font:inherit;font-size:12px;cursor:pointer}
      .dsh-adv-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.1))}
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

    function formatContext(ctxWin) {
      if (typeof ctxWin !== 'number' || !Number.isFinite(ctxWin) || ctxWin <= 0) return undefined
      if (ctxWin >= 1_000_000) return `${Math.round(ctxWin / 100_000) / 10}M`
      return `${Math.round(ctxWin / 1000)}K`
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
      return `${usage.calls} ${copy.spendCalls} · ${copy.spendInput} ${scaled(usage.input)}${cached} · ${copy.spendOutput} ${scaled(usage.output)}${elapsed}`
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

      function sessionStatus(sessionId) {
        const key = sessionId ?? '__global__'
        const fetched = bySession.get(key)
        const summary = sessionSummary(sessionId)
        const subagent = isSubagentSession(sessionId) || fetched?.isSubagent === true
        const reactivePreset = summary?.projectionValues?.agentPreset
        const active = !subagent && (
          typeof reactivePreset === 'string'
            ? reactivePreset === 'advisor'
            : (fetched?.active ?? false)
        )
        const isBlank = typeof summary?.blank === 'boolean'
          ? summary.blank
          : (fetched?.isBlank ?? true)
        return {
          ...(fetched ?? {}),
          active,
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

      /** Adopt DSH's active UI locale and re-render every widget when it switches. */
      function bindLocale(localeService) {
        if (localeService === undefined || localeService === null) return () => {}
        const applyLocale = () => {
          try {
            const snap = localeService.getLocale?.() ?? localeService.getSnapshot?.()
            const active = typeof snap === 'string' ? snap : snap?.active
            if (typeof active !== 'string' || active.length === 0) return
            const nextCopy = copies[/^zh/i.test(active) ? 'zh' : 'en']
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
              bySession.set(sessionId, {
                ...prev,
                live: payload.live === null ? undefined : payload.live,
              })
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

      async function load(sessionId, refresh = false, withProviders = true) {
        const key = sessionId ?? '__global__'
        const inflightKey = `${key}\u0000${withProviders ? 'full' : 'lite'}`
        if (!refresh && inflight.has(inflightKey)) return inflight.get(inflightKey)
        const promise = fetchState(sessionId, refresh, withProviders)
          .then((next) => {
            const prev = bySession.get(key)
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
                  requirements: next.requirements,
                  providers: prev.providers,
                }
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
          })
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

      function openDialog(sessionId, triggerEl = null) {
        dialogSessionId = sessionId
        dialogOpen = true
        dialogReturnFocus = triggerEl
        void load(sessionId, false).catch(() => {})
        emit()
      }

      function closeDialog() {
        dialogOpen = false
        const target = dialogReturnFocus
        dialogReturnFocus = null
        emit()
        if (target && typeof target.focus === 'function') {
          try { target.focus() } catch {}
        }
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
          bySession.set(sessionId, { ...(bySession.get(sessionId) ?? {}), live })
          emit()
        },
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
        openDialog,
        closeDialog,
        getDialog: () => ({ open: dialogOpen, sessionId: dialogSessionId }),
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

      useEffect(() => {
        if (!state.active || !stream) return
        return store.retainEvents(sessionId)
      }, [store, sessionId, state.active, stream])

      useEffect(() => {
        if (!state.active || !live) return
        // Shared per session: one timer serves the pill, the dock, the dialog
        // host and every card instead of one timer each.
        return store.retainPoll(sessionId, isRunning)
      }, [store, sessionId, state.active, isRunning, live])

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
      const [intervalDraft, setIntervalDraft] = useState('')
      const [guidelinesDraft, setGuidelinesDraft] = useState('')
      const [guidelinesEditing, setGuidelinesEditing] = useState(false)
      const [requirementsEditing, setRequirementsEditing] = useState(false)
      const [requirementsDraft, setRequirementsDraft] = useState('')
      const [requirementsBusy, setRequirementsBusy] = useState(false)
      const [highlight, setHighlight] = useState(0)
      const [keyboardActive, setKeyboardActive] = useState(false)
      const dialogRef = useRef(null)
      const searchRef = useRef(null)
      const listRef = useRef(null)

      const isPrimary = store.isPrimaryDialogHost(hostId)
      const activeOpen = open && isPrimary

      useEffect(() => {
        if (!activeOpen) return
        setError(undefined)
        setQuery('')
        setAlsoDefault(false)
        setIntervalDraft('')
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
          if (event.key === 'Escape') {
            event.preventDefault()
            store.closeDialog()
            return
          }
          // Keep keyboard focus inside the modal dialog.
          if (event.key === 'Tab') {
            const root = dialogRef.current
            if (root === null || typeof root.querySelectorAll !== 'function') return
            const focusable = root.querySelectorAll(
              'button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])',
            )
            if (focusable.length === 0) return
            const first = focusable[0]
            const last = focusable[focusable.length - 1]
            if (event.shiftKey && document.activeElement === first) {
              event.preventDefault()
              last.focus()
            } else if (!event.shiftKey && document.activeElement === last) {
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
      const customInterval = ![5, 10, 15, 20].includes(reviewEverySteps)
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

      if (!activeOpen) return null

      const applyPatch = async (patch, options = {}) => {
        setBusy(true)
        setError(undefined)
        try {
          await store.update(sessionId, {
            ...patch,
            scope,
            ...(scope === 'session' && alsoDefault && options.alsoDefault !== false ? { alsoSetDefault: true } : {}),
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
        await applyPatch({
          provider: providerId,
          model: modelObj.model,
          ...(chosenEffort ? { reasoningEffort: chosenEffort } : {}),
        })
      }

      const pickNone = async () => {
        await applyPatch({ clear: true })
        store.closeDialog()
      }

      const applyInterval = () => {
        const steps = Number(intervalDraft)
        if (!Number.isInteger(steps) || steps < 1 || steps > 100) {
          setError(`${copy.intervalLabel}: 1–100`)
          return
        }
        setIntervalDraft('')
        void applyPatch({ reviewEverySteps: steps })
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
        }, [
          h('div', { className: 'dsh-adv-head', key: 'head' }, [
            h('div', { key: 'copy' }, [
              h('h2', { key: 't' }, copy.title),
              h('p', { key: 'd' }, copy.detail),
            ]),
            h('button', {
              key: 'x',
              type: 'button',
              className: 'dsh-adv-close',
              'aria-label': copy.close,
              onClick: () => store.closeDialog(),
            }, '×'),
          ]),
          h('div', { className: 'dsh-adv-controls', key: 'controls' }, [
            h('div', { className: 'dsh-adv-scope', key: 'scope' }, [
              h('span', { key: 'lbl' }, isBlank ? copy.scopeBefore : copy.scopeDuring),
              !isBlank ? h('label', { className: 'dsh-adv-checklabel', key: 'def' }, [
                h('input', {
                  key: 'cb',
                  type: 'checkbox',
                  checked: alsoDefault,
                  onChange: (e) => setAlsoDefault(e.target.checked),
                }),
                h('span', { key: 'txt' }, copy.alsoDefault),
              ]) : null,
              !isBlank && state.hasSessionOverride === true
                ? h('button', {
                    key: 'reset',
                    type: 'button',
                    className: 'dsh-adv-btn dsh-adv-reset',
                    disabled: busy,
                    onClick: () => void applyPatch({ reset: true }),
                  }, copy.followDefault)
                : null,
            ]),
            h('div', { className: 'dsh-adv-seg-row', key: 'mode' }, [
              h('span', { className: 'dsh-adv-seg-title', key: 'lbl' }, copy.interventionLabel),
              h('div', { className: 'dsh-adv-seg', key: 'seg' }, [
                h('button', {
                  key: 'ondemand',
                  type: 'button',
                  className: 'dsh-adv-seg-btn',
                  'aria-pressed': intervention === 'on_demand',
                  disabled: busy,
                  onClick: () => void applyPatch({ intervention: 'on_demand' }),
                }, copy.onDemand),
                h('button', {
                  key: 'proactive',
                  type: 'button',
                  className: 'dsh-adv-seg-btn',
                  'aria-pressed': intervention === 'proactive',
                  disabled: busy,
                  onClick: () => void applyPatch({ intervention: 'proactive' }),
                }, copy.proactive),
                h('button', {
                  key: 'hybrid',
                  type: 'button',
                  className: 'dsh-adv-seg-btn',
                  'aria-pressed': intervention === 'hybrid',
                  disabled: busy,
                  onClick: () => void applyPatch({ intervention: 'hybrid' }),
                }, copy.hybrid),
              ]),
              intervention !== 'on_demand' ? h('div', { className: 'dsh-adv-intervals', key: 'iv' }, [
                h('span', { className: 'dsh-adv-hint', key: 'il' }, `${copy.intervalLabel} `),
                ...INTERVAL_OPTIONS.map(n => h('button', {
                  key: n,
                  type: 'button',
                  className: 'dsh-adv-int-btn',
                  'aria-pressed': reviewEverySteps === n,
                  disabled: busy,
                  onClick: () => void applyPatch({ reviewEverySteps: n }),
                }, `${n} ${copy.stepsUnit}`)),
                // A session saved with a non-standard interval must show it,
                // otherwise the row looks like nothing is selected.
                customInterval ? h('button', {
                  key: 'custom',
                  type: 'button',
                  className: 'dsh-adv-int-btn',
                  'aria-pressed': true,
                  disabled: busy,
                  onClick: () => void applyPatch({ reviewEverySteps }),
                }, `${reviewEverySteps} ${copy.stepsUnit} · ${copy.intervalCustom}`) : null,
                h('input', {
                  key: 'custom-input',
                  type: 'number',
                  min: 1,
                  max: 100,
                  className: 'dsh-adv-search dsh-adv-int-input',
                  style: { width: '72px', padding: '2px 8px', fontSize: '11px' },
                  placeholder: `${copy.intervalLabel} ${reviewEverySteps}`,
                  value: intervalDraft,
                  disabled: busy,
                  onChange: (e) => setIntervalDraft(e.target.value),
                  onKeyDown: (e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      applyInterval()
                    }
                  },
                }),
                h('button', {
                  key: 'custom-apply',
                  type: 'button',
                  className: 'dsh-adv-int-btn',
                  disabled: busy || intervalDraft.trim().length === 0,
                  onClick: () => applyInterval(),
                }, copy.intervalApply),
              ]) : null,
            ]),
            h('div', { className: 'dsh-adv-hint', key: 'hint' },
              intervention === 'hybrid' ? copy.hybridHint
                : intervention === 'proactive' ? copy.proactiveHint
                  : copy.onDemandHint),
            sameAsMain ? h('div', { className: 'dsh-adv-warn', key: 'same' }, copy.sameModelHint) : null,
            spendLine === undefined
              ? null
              : h('div', { className: 'dsh-adv-spend', key: 'spend' }, `${copy.spendLabel}: ${spendLine}`),
            state.budgetPaused === true || state.budget?.paused === true
              ? h('div', { className: 'dsh-adv-warn', key: 'budget' }, copy.budgetPausedHint)
              : null,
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
                      typeof item.inputTokens === 'number' ? `in ${item.inputTokens}` : undefined,
                      typeof item.outputTokens === 'number' ? `out ${item.outputTokens}` : undefined,
                      item.model,
                    ].filter(part => part !== undefined && part !== '').join(' · ')
                    return typeof item.body === 'string' && item.body.length > 0
                      ? h('details', { className: 'dsh-adv-recent-entry', key: index }, [
                          h('summary', { key: 's' }, `[${item.round}] ${item.summary}`),
                          meta.length === 0 ? null : h('div', { className: 'dsh-adv-recent-meta', key: 'm' }, meta),
                          h('div', { className: 'dsh-adv-recent-body', key: 'b' }, item.body),
                        ])
                      : h('div', { className: 'dsh-adv-recent-item', key: index }, [
                          h('div', { key: 's' }, `[${item.round}] ${item.summary}`),
                          meta.length === 0 ? null : h('div', { className: 'dsh-adv-recent-meta', key: 'm' }, meta),
                        ])
                  }),
                ])
              : null,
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
                      ? h('button', { type: 'button', className: 'dsh-adv-btn dsh-adv-primary', disabled: requirementsBusy, onClick: () => void saveRequirements() }, copy.requirementsSave)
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
                    ? h('span', { className: 'dsh-adv-badge', key: 'on', style: { marginLeft: '6px' } }, copy.guidelinesActive)
                    : state.reviewGuidelinesDisabled === true
                      ? h('span', { className: 'dsh-adv-badge', key: 'off', 'data-warn': true, style: { marginLeft: '6px' } }, copy.guidelinesDisabled)
                      : null,
                ]),
                !isBlank && state.reviewGuidelinesScope === 'session'
                  ? h('button', {
                      key: 'inherit',
                      type: 'button',
                      className: 'dsh-adv-btn dsh-adv-reset',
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
                  className: 'dsh-adv-int-btn dsh-adv-chip',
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
                  ? h('span', { className: 'dsh-adv-badge', key: 'repo', style: { marginLeft: 'auto' } }, copy.repoRulesBadge)
                  : null,
              ]),
              h('textarea', {
                key: 'area',
                className: 'dsh-adv-guidelines-area',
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
          ]),
          h('div', { className: 'dsh-adv-search-wrap', key: 'search' },
            h('input', {
              ref: searchRef,
              type: 'search',
              className: 'dsh-adv-search',
              placeholder: copy.searchPlaceholder,
              value: query,
              onChange: (e) => {
                setQuery(e.target.value)
                setHighlight(0)
                setKeyboardActive(false)
              },
              onKeyDown: (e) => {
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
                }
              },
            }),
          ),
          error === undefined ? null : h('div', { className: 'dsh-adv-error', key: 'err' }, `${copy.error}: ${error}`),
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
              current === null ? h('span', { className: 'dsh-adv-check', key: 'c' }, '✓') : null,
            ]),
            !state.ready || state.providers === undefined
              ? h('div', { className: 'dsh-adv-status', key: 'loading' }, copy.loading)
              : providers.length === 0
                ? h('div', { className: 'dsh-adv-status', key: 'empty' }, copy.empty)
                : filteredProviders.length === 0
                  ? h('div', { className: 'dsh-adv-status', key: 'nomatch' }, copy.noMatch)
                  : filteredProviders.map(provider =>
                    h('div', { className: 'dsh-adv-group', key: provider.provider }, [
                      h('h3', { key: 'h' }, provider.name ?? provider.provider),
                      provider.error === undefined ? null : h('div', { className: 'dsh-adv-status', key: 'pe' }, provider.error),
                      ...(provider.models ?? []).map((model) => {
                        const selected = current !== null && current !== undefined
                          && current.provider === provider.provider && current.model === model.model
                        const ctxLabel = formatContext(model.contextWindow)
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
                                ctxLabel ? h('span', { className: 'dsh-adv-badge', key: 'ctx' }, ctxLabel) : null,
                                typeof model.contextWindow === 'number' && model.contextWindow >= 500_000
                                  ? h('span', { className: 'dsh-adv-badge', 'data-warn': true, key: 'lctx' }, copy.largeCtxBadge)
                                  : null,
                                model.supportsImages ? h('span', { className: 'dsh-adv-badge', key: 'vis' }, copy.visionBadge) : null,
                              ]),
                              h('span', { className: 'dsh-adv-id', key: 'id' }, `${provider.provider} / ${model.model}`),
                            ]),
                            selected ? h('span', { className: 'dsh-adv-check', key: 'c' }, '✓') : null,
                          ]),
                          selected && efforts.length > 0
                            ? h('div', { className: 'dsh-adv-efforts', key: 'eff' }, [
                                h('span', { className: 'dsh-adv-efforts-lbl', key: 'el' }, `${copy.effortLabel}:`),
                                ...efforts.map((eff) => {
                                  const activeEff = (current?.reasoningEffort ?? model.defaultEffort) === eff
                                  return h('button', {
                                    key: eff,
                                    type: 'button',
                                    className: 'dsh-adv-effort-btn',
                                    'aria-pressed': activeEff,
                                    disabled: busy,
                                    onClick: () => void pickModel(provider.provider, model, eff),
                                  }, eff)
                                }),
                                h('button', {
                                  key: '__default__',
                                  type: 'button',
                                  className: 'dsh-adv-effort-btn',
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
          h('div', { className: 'dsh-adv-foot', key: 'foot' }, [
            // FEAT-1: a review the user asks for, without changing the mode.
            !isBlank && current !== null && current !== undefined
              ? h('button', {
                  key: 'review',
                  type: 'button',
                  className: 'dsh-adv-btn dsh-adv-review-action',
                  disabled: busy || state.live?.status === 'running',
                  title: copy.reviewNowHint,
                  onClick: async () => {
                    setBusy(true)
                    setError(undefined)
                    try {
                      await store.triggerReview(sessionId)
                      store.closeDialog()
                    } catch (cause) {
                      setError(cause instanceof Error ? cause.message : String(cause))
                    } finally {
                      setBusy(false)
                    }
                  },
                }, copy.reviewNow)
              : null,
            h('button', {
              key: 'refresh',
              type: 'button',
              className: 'dsh-adv-btn',
              disabled: busy,
              onClick: () => void store.load(sessionId, true).catch(e => setError(e instanceof Error ? e.message : String(e))),
            }, copy.refresh),
            h('button', {
              key: 'done',
              type: 'button',
              className: 'dsh-adv-btn',
              onClick: () => store.closeDialog(),
            }, copy.close),
          ]),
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

      if (!state.active) return null
      if (placement === 'hero' && !state.isBlank) return null
      if (placement === 'header' && state.isBlank) return null

      const modelName = resolveDisplayName(state)
      const effort = state.selection && state.selection.reasoningEffort
      const isProactive = state.intervention === 'proactive'
      const isHybrid = state.intervention === 'hybrid'
      const elapsedSec = running && typeof live.startedAt === 'number'
        ? Math.max(0, Math.floor((now - live.startedAt) / 1000))
        : 0

      let textLabel
      if (running) {
        const prefix = waitingLabel(live.kind)
        textLabel = elapsedSec >= 2 ? `${prefix} · ${elapsedSec}s` : prefix
      } else if (modelName === undefined) {
        textLabel = copy.pick
      } else {
        textLabel = `${copy.seat} · ${modelName}${effort ? ` (${effort})` : ''}`
      }

      // The pill is the always-visible surface: put the full picture in its
      // tooltip instead of widening it.
      const modeLabel = isProactive ? copy.proactive : isHybrid ? copy.hybrid : copy.onDemand
      const spendText = formatSpend(state.usage)
      const pillTitle = [
        copy.title,
        modelName === undefined ? copy.pick : `${copy.seat}: ${modelName}${effort ? ` (${effort})` : ''}`,
        `${copy.interventionLabel}: ${modeLabel}`,
        ...(spendText === undefined ? [] : [spendText]),
      ].join(' · ')

      return h('button', {
        ref: btnRef,
        type: 'button',
        className: 'dsh-adv-pill',
        'data-empty': modelName === undefined && !running,
        'data-running': running,
        title: pillTitle,
        onClick: () => store.openDialog(sessionId, btnRef.current),
      },
      running ? h('span', { className: 'dsh-adv-dot', 'aria-hidden': true }) : h(AdvisorGlyph),
      h('span', { className: 'dsh-adv-pill-name' }, textLabel),
      isProactive && !running ? h('span', { className: 'dsh-adv-pill-tag' }, copy.proactiveTag) : null,
      isHybrid && !running ? h('span', { className: 'dsh-adv-pill-tag' }, copy.hybrid) : null)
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
      if (!state.active || state.isBlank === true) return null
      if (state.selection === undefined || state.selection === null) return null
      if (state.live?.status === 'running') return null

      return h('button', {
        type: 'button',
        className: 'dsh-adv-pill dsh-adv-review-now',
        title: copy.reviewNowHint,
        disabled: busy,
        'data-running': busy,
        onClick: () => {
          setBusy(true)
          void store.triggerReview(sessionId).catch(() => {}).finally(() => setBusy(false))
        },
      },
      busy ? h('span', { className: 'dsh-adv-dot', 'aria-hidden': true }) : h(AdvisorGlyph),
      h('span', { className: 'dsh-adv-pill-name' }, copy.reviewNow))
    }

    function AdvisorModelMenuOption({ store, ctx, sessionId, locked, dismiss }) {
      const state = useAdvisorSession(store, ctx, sessionId)
      if (!state.active) return null

      const modelName = resolveDisplayName(state)
      const effort = state.selection && state.selection.reasoningEffort
      const valueText = modelName === undefined
        ? copy.pick
        : effort
          ? `${modelName} · ${effort}`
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
        if (liveStatus !== 'no_concerns' && liveStatus !== 'unavailable' && liveStatus !== 'cancelled') return
        if (liveUpdatedAt === undefined) return
        const ttl = liveStatus === 'unavailable' ? 20_000 : liveStatus === 'cancelled' ? 8_000 : 15_000
        const remaining = ttl - (Date.now() - liveUpdatedAt)
        if (remaining <= 0) return
        const id = window.setTimeout(() => setNow(Date.now()), remaining + 100)
        return () => window.clearTimeout(id)
      }, [running, liveStatus, liveUpdatedAt])

      if (!state.active || live === undefined) return null

      if (running) {
        const secs = typeof live.startedAt === 'number' ? Math.max(0, Math.floor((now - live.startedAt) / 1000)) : 0
        const head = waitingLabel(live.kind)
        let line = `${head} (${live.model})`
        if (live.fallback === true) line += copy.fallbackSuffix
        // One formatter for the dock and the in-flight card, so the two can
        // never describe the same call differently.
        const progressLine = formatLiveProgress(live)
        if (progressLine !== undefined) line += ` · ${progressLine}`
        if (secs >= 15) line += ` · ${copy.waitedPrefix} ${secs}s`
        if (secs >= 35) line += ` · ${copy.interruptHint(formatTimeout(state.timeoutSeconds))}`
        return h('div', { className: 'dsh-adv-dock', role: 'status' }, [
          h('span', { className: 'dsh-adv-dot', key: 'd', 'aria-hidden': true }),
          h('span', { className: 'dsh-adv-dock-text', key: 't' }, line),
          // FEAT-1: cancel the running consultation without sending a message.
          h('button', {
            key: 'cancel',
            type: 'button',
            className: 'dsh-adv-dock-cancel',
            title: copy.cancelAction,
            onClick: () => {
              void store.cancelReview(sessionId).catch(() => {})
            },
          }, copy.cancelAction),
        ])
      }

      // FEAT-1: the consultation was cancelled from here; say so briefly.
      if (live.status === 'cancelled' && typeof live.updatedAt === 'number'
        && live.updatedAt > store.getDismissedAt(sessionId)
        && Date.now() - live.updatedAt < 8_000) {
        return h('div', { className: 'dsh-adv-dock', role: 'status', 'data-state': 'cancelled' }, [
          h(AdvisorGlyph, { key: 'g' }),
          h('span', { className: 'dsh-adv-dock-text', key: 't' }, copy.cancelledHint),
          h('button', {
            key: 'x',
            type: 'button',
            className: 'dsh-adv-dock-close',
            'aria-label': copy.close,
            onClick: () => store.dismissNoConcerns(sessionId, live.updatedAt),
          }, '×'),
        ])
      }

      // A failed automatic review used to be completely invisible: the advisor
      // was simply absent from a turn. Surface it briefly instead.
      if (live.status === 'unavailable' && typeof live.updatedAt === 'number'
        && live.updatedAt > store.getDismissedAt(sessionId)
        && Date.now() - live.updatedAt < 20_000) {
        const detail = typeof live.summary === 'string' && live.summary.length > 0 ? `: ${live.summary}` : ''
        return h('div', { className: 'dsh-adv-dock', role: 'status', 'data-state': 'unavailable' }, [
          h(AdvisorGlyph, { key: 'g' }),
          h('span', { className: 'dsh-adv-dock-text', key: 't' }, `${copy.unavailableHint}${detail}`),
          h('button', {
            key: 'x',
            type: 'button',
            className: 'dsh-adv-dock-close',
            'aria-label': copy.close,
            onClick: () => store.dismissNoConcerns(sessionId, live.updatedAt),
          }, '×'),
        ])
      }

      const dismissedAt = store.getDismissedAt(sessionId)
      if (live.status === 'no_concerns' && typeof live.updatedAt === 'number'
        && live.updatedAt > dismissedAt && Date.now() - live.updatedAt < 15_000) {
        const stepPart = live.step !== undefined ? ` (${copy.stepPrefix}${live.step}${copy.stepSuffix})` : ''
        return h('div', { className: 'dsh-adv-dock', role: 'status' }, [
          h(AdvisorGlyph, { key: 'g' }),
          h('span', { className: 'dsh-adv-dock-text', key: 't' }, `${noConcernsLabel(live.kind)}${stepPart}`),
          h('button', {
            key: 'x',
            type: 'button',
            className: 'dsh-adv-dock-close',
            'aria-label': copy.close,
            onClick: () => store.dismissNoConcerns(sessionId, live.updatedAt),
          }, '×'),
        ])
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

    function AdvisorToolView({ store, ctx, sessionId, block, useDisclosure }) {
      const done = block !== undefined && block !== null && 'kind' in block
      const running = !done
      // Only the in-flight card needs live status: every settled card used to
      // keep its own timer and SSE stream alive for the life of the page.
      const state = useAdvisorSession(store, ctx, sessionId, { poll: running, events: running, full: running })
      const disclosure = typeof useDisclosure === 'function' ? useDisclosure() : { expanded: false, toggle: () => {} }
      const startedAtRef = useRef(Date.now())
      const [now, setNow] = useState(() => Date.now())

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
        return h('div', { className: 'dsh-adv-tool' },
          h('div', { className: 'dsh-adv-tool-head' }, [
            h('span', { className: 'dsh-adv-dot', key: 'd', 'aria-hidden': true }),
            h('span', { className: 'dsh-adv-tool-title', key: 't' }, copy.toolTitle),
            h('span', { className: 'dsh-adv-tool-meta', key: 'm' }, parts.join(' · ')),
          ]),
        )
      }

      const rawOut = parseToolResultText(block)
      const lines = rawOut.split('\n')
      const firstLine = lines[0] ?? ''
      const bodyText = firstLine.startsWith('Advisor · ')
        ? lines.slice(1).join('\n').trim()
        : rawOut.trim()
      const headerLabel = firstLine.startsWith('Advisor · ')
        ? firstLine.replace(/^Advisor · /, '')
        : modelName

      return h('div', { className: 'dsh-adv-tool' }, [
        h('button', {
          key: 'head',
          type: 'button',
          className: 'dsh-adv-tool-head',
          'aria-expanded': disclosure.expanded === true,
          onClick: () => disclosure.toggle?.(),
        }, [
          h(AdvisorGlyph, { key: 'g' }),
          h('span', { className: 'dsh-adv-tool-title', key: 't' }, copy.toolTitle),
          h('span', { className: 'dsh-adv-tool-meta', key: 'm' },
            [headerLabel, question].filter(Boolean).join(' · ')),
          h(ChevronRight, {
            key: 'c',
            style: { transform: disclosure.expanded ? 'rotate(90deg)' : 'none', transition: 'transform .12s', flex: 'none' },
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
                    h('pre', { className: 'dsh-adv-tool-pre', key: 'at' }, bodyText),
                  ])
                : null,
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

        // 4) Live consultation / periodic review dock above composer.
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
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
              return store.sessionStatus(sid).active === true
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
                const rows = [
                  {
                    id: '__open_dialog__',
                    label: copy.cmdAdvanced,
                    detail: copy.cmdAdvancedDetail,
                  },
                  // FEAT-1: the dock's two actions are reachable from the command.
                  ...(st.isBlank === true || cur === null || cur === undefined || runningReview
                    ? []
                    : [{ id: '__review_now__', label: copy.reviewNow, detail: copy.reviewNowHint }]),
                  ...(runningReview ? [{ id: '__cancel_review__', label: copy.cancelAction, detail: copy.cancelRunningHint }] : []),
                  {
                    id: '__none__',
                    label: copy.noneRow,
                    detail: copy.noneDesc,
                    ...(cur === null ? { active: true } : {}),
                  },
                ]
                for (const p of st.providers ?? []) {
                  if (p.error !== undefined) continue
                  const gLabel = p.name ?? p.provider
                  for (const m of p.models ?? []) {
                    const active = cur !== null && cur !== undefined
                      && cur.provider === p.provider && cur.model === m.model
                    rows.push({
                      id: `${p.provider}/${m.model}`,
                      label: m.name ?? m.model,
                      group: { name: p.provider, label: gLabel },
                      ...(active ? { active: true } : {}),
                    })
                  }
                }
                return rows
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
                await store.update(sid, {
                  provider,
                  model,
                  ...(defaultEffort ? { reasoningEffort: defaultEffort } : {}),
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
