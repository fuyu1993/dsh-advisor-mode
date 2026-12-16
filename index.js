/*
 * Advisor mode — compatibility entry and Host UI row (v1.2.0).
 *
 * Since v1.1.0 the runtime lives in `./core.js` (exported as
 * `@fuyu1993/dsh-advisor-mode/core`) and the default `cordis.patch.yml` mounts
 * it once at the Host level, with this module as the process-wide Host UI row
 * (`hostUi: true`). Since v1.2.0 no agent preset is registered by default; the
 * historical `advisor` preset is available only through the optional
 * `legacy-preset.patch.yml`.
 *
 * This module keeps the backward-compatible entry point:
 *   - `config.hostUi === true` mounts only the Host UI routes (`./ui.js`);
 *   - otherwise it forwards to `./core.js`, so a preset can still mount the
 *     runtime explicitly with one row (`@fuyu1993/dsh-advisor-mode/core` is the
 *     preferred standalone row).
 *
 * @module dsh-advisor-mode
 */

import { apply as applyAdvisorUi } from './ui.js'
import { apply as applyAdvisorCore } from './core.js'

export { redactSecrets } from './prompts.js'
export { consultationOffered } from './tools.js'

export const name = 'advisor-mode'
// Services are injected selectively via `ctx.inject(...)` based on `config.hostUi`
// so the Host UI row (`hostUi: true`) waits for `webServer` without requiring `tools`,
// and the preset row waits for `tools`.
export const inject = []

export function apply(ctx, config = {}) {
  if (config.hostUi === true) {
    ctx.inject(['webServer'], (scope) => {
      applyAdvisorUi(scope)
    })
    return
  }

  ctx.inject(['tools'], (toolCtx) => {
    applyAdvisorCore(toolCtx, config)
  })
}
