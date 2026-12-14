# @fuyu1993/dsh-advisor-mode

## Summary

Advisor mode (`advisor`) is an agent preset for DeepSeek Harness that preserves Standard's full 24-plugin inventory (DSH 0.3.0-rc.1: `tool-document`, `tool-cordis`) and adds a user-chosen read-only advisor model, inspired by MiniMax Code Advisor Mode.

Three intervention modes are supported and switchable in the UI:

- `on_demand` (default): exposes `consult_advisor` so the main model consults the advisor before multi-step work, when stuck, before switching approaches, and before final delivery.
- `proactive`: withdraws `consult_advisor` from the main model (per-Agent tool set where the Host exposes `@deepseek-ai/dsh-tools/pipeline`; otherwise the call is refused) and runs automatic runtime checks every N steps (default 10) using a dedicated mid-task prompt (`NO_CONCERNS` stays silent) plus a pre-delivery review before completing a turn.
- `hybrid`: keeps `consult_advisor` available and the same runtime backstop; a consultation resets the weighted step counter, so an explicit ask is never double-charged.

## Selection Entries (Before & During Conversations)

- **Before conversation (`conversation.hero.options`)**: pill beside the preset selector on the home screen; edits save as the global default.
- **Composer model menu (`conversation.input.model.options`)**: native menu row inside the bottom-right model selector (available both before and during conversations).
- **Session header (`conversation.session.header.actions`)**: live pill beside the preset badge during active conversations; edits default to the current session (with an option to also save as default).
- **`/advisor` slash command (`commandUi`)**: fuzzy-searchable popup command in the composer (available both before and during conversations).
- **Live dock (`conversation.composer.dock`)**: shows elapsed wait time, 5-minute/interrupt hints while consulting, and quiet `no concerns` status after proactive check-ins.
- **Fallback tools**: `advisor_models` and `advisor_select` remain available for non-browser hosts.

## Files & Architecture

- `state.js`: shared atomic preference persistence (`$DSH_HOME/advisor-mode.json`, global + per-session overrides + explicit `null` for None), the in-memory `liveStatus` registry, and the shared per-task usage ledger / runtime-defaults registry the Host UI reads.
- `ui.js`: Host service `advisor-mode-api` exposing loopback-only `GET /api/advisor-mode/state` and same-origin `POST /api/advisor-mode/select`, including reasoning efforts, context windows, image modality metadata, the session's own provider/model, and review history. `POST reset: true` drops a session override so it follows the global default again. Preferences are read through a stamp-validated cache (`mtimeMs:size`), session facts are resolved newest-first, and the SSE stream also carries usage, review history and preference changes.
- `index.js`: preset-scoped plugin registering tools, protocol section, budgeted image-aware transcript builder, `agent/pre-step` periodic review hook, `tools/execute` change tracker (advisor tools and session-only tools never dirty the gate), and `agent/turn-stopping` finish check/reminder using `plugin:advisor-mode` notice envelopes. All review kinds share one system prompt (only the trailing request differs) so provider prefix caching survives the next review. A consultation of already-changed work also receives bounded repository evidence, including excerpts of newly added untracked files and the staged snapshot when no first commit exists. Git status is read as NUL-separated porcelain with unquoted paths, symlinks are never read, and files whose names look like credentials keep their path but hide their diff body. Failed or interrupted reviews spend no consultation quota and leave the change unreviewed, and they do not consume the per-turn pre-delivery budget; two consecutive failures suspend retries until the next turn. Runtime notices are labelled `[runtime notice]` in the advisor transcript and are the first entries dropped when trimming. A subagent cannot call `consult_advisor`. DSH 0.2.3-alpha.2 removed `ctx.tools.register(tool, { when })`, so the tool is offered per Agent through an `AgentToolRegistry` when that package resolves, and an execute-time guard enforces the same rule everywhere else. Workspace fingerprints hash git output as a stream, so a large diff never has to be buffered.
- `client.js`: browser plugin mounting the four selection entries, shared configuration modal (spend line, review counts with recent advice, same-provider/model hint, custom interval, review-rules editor with session disable/inherit, restore-global-default), `/advisor` command, and live status dock using `--dsw-alias-*` theme tokens. Copy follows the DSH locale service and re-renders on language changes. Reasoning models show a thinking/writing phase with progress in both the dock and the tool card; the search box supports arrow-key navigation. Status polling is one shared timer per session that omits the model directory; the catalogue is fetched lazily once per session, the session-list subscription is shared, SSE connects/reconnects drive the poll cadence, and returning to the tab reconciles immediately.
