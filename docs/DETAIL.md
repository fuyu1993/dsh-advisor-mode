# @fuyu1993/dsh-advisor-mode

## Summary

Advisor mode (`advisor`) is an agent preset for DeepSeek Harness that preserves Standard's full 23-plugin inventory and adds a user-chosen read-only advisor model, inspired by MiniMax Code Advisor Mode.

Two intervention modes are supported and switchable in the UI:

- `on_demand` (default): exposes `consult_advisor` so the main model consults the advisor before multi-step work, when stuck, before switching approaches, and before final delivery.
- `proactive`: hides `consult_advisor` via DSH's conditional tool gate (`when`) and runs automatic runtime checks every N steps (default 10) using a dedicated mid-task prompt (`NO_CONCERNS` stays silent) plus a pre-delivery review before completing a turn.

## Selection Entries (Before & During Conversations)

- **Before conversation (`conversation.hero.options`)**: pill beside the preset selector on the home screen; edits save as the global default.
- **Composer model menu (`conversation.input.model.options`)**: native menu row inside the bottom-right model selector (available both before and during conversations).
- **Session header (`conversation.session.header.actions`)**: live pill beside the preset badge during active conversations; edits default to the current session (with an option to also save as default).
- **`/advisor` slash command (`commandUi`)**: fuzzy-searchable popup command in the composer (available both before and during conversations).
- **Live dock (`conversation.composer.dock`)**: shows elapsed wait time, 5-minute/interrupt hints while consulting, and quiet `no concerns` status after proactive check-ins.
- **Fallback tools**: `advisor_models` and `advisor_select` remain available for non-browser hosts.

## Files & Architecture

- `state.js`: shared atomic preference persistence (`$DSH_HOME/advisor-mode.json`, global + per-session overrides + explicit `null` for None) and in-memory `liveStatus` registry.
- `ui.js`: Host service `advisor-mode-api` exposing loopback-only `GET /api/advisor-mode/state` and same-origin `POST /api/advisor-mode/select`, including reasoning efforts, context windows, and image modality metadata.
- `index.js`: preset-scoped plugin registering tools, protocol section, image-aware transcript builder, `agent/pre-step` periodic review hook, `tools/execute` mutation tracker, and `agent/turn-stopping` finish check/reminder using `plugin:advisor-mode` notice envelopes.
- `client.js`: browser plugin mounting the four selection entries, shared configuration modal, `/advisor` command, and live status dock using `--dsw-alias-*` theme tokens.
