/*
 * Ambient declarations for the JSDoc `tsc --checkJs` pass (NEXT-24).
 *
 * Only host/browser symbols that are not covered by `@types/node` and the DOM
 * library live here. Everything else is documented inline with JSDoc.
 */

/** Minimal shape of the DSH per-Agent tool registry module. */
declare module '@deepseek-ai/dsh-tools/pipeline' {
  export class AgentToolRegistry {
    register(tool: unknown): () => void
    set(agent: unknown, names: string[]): void
  }
}

interface Window {
  __ModuleLoader__?: { load(mod: unknown): void }
  __dshAdvisorStore?: unknown
}
