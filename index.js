/*
 * Advisor mode — the `advisor` preset entry (Standard + advisor).
 *
 * Since v1.0.0 the runtime lives in `./core.js` (exported as
 * `@fuyu1993/dsh-advisor-mode/core`) and can be mounted inside ANY preset by
 * appending one row. This module is kept as the backward-compatible entry
 * point:
 *
 *   - `@fuyu1993/dsh-advisor-mode` (this file) still mounts the advisor
 *     runtime and the Host UI row (`hostUi: true`) exactly as before, so
 *     existing `cordis.patch.yml` files keep working unchanged;
 *   - new presets that are not the `advisor` preset should mount
 *     `@fuyu1993/dsh-advisor-mode/core` directly, which needs no Host UI row
 *     of its own.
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
