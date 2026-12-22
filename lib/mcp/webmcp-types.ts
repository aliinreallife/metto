// Minimal WebMCP browser typings.
//
// WebMCP is experimental and not yet in TypeScript's DOM lib, so this is the
// smallest local declaration needed. Shapes below follow the documented
// `document.modelContext.registerTool` draft API and fall back to the earlier
// `navigator.modelContext` Chrome preview surface. Everything degrades to a
// no-op when neither is present.

export type WebMCPContentItem = { type: "text"; text: string };

export type WebMCPToolResult = {
  content: WebMCPContentItem[];
  structuredContent?: unknown;
  isError?: boolean;
};

export type WebMCPExecuteContext = {
  signal?: AbortSignal;
};

export type WebMCPToolDefinition = {
  name: string;
  description?: string;
  /** Plain JSON Schema (NOT zod) — from lib/mcp/tool-defs.ts. */
  inputSchema: Record<string, unknown>;
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
  execute: (
    args: unknown,
    context?: WebMCPExecuteContext,
  ) => Promise<WebMCPToolResult>;
};

export type WebMCPRegistration =
  | { unregister?: () => void }
  | (() => void)
  | void;

export type ModelContext = {
  registerTool: (tool: WebMCPToolDefinition, options?: { signal?: AbortSignal }) => WebMCPRegistration;
};

declare global {
  interface Document {
    readonly modelContext?: ModelContext;
  }
  interface Navigator {
    readonly modelContext?: ModelContext;
  }
}

/** Feature detection: null when WebMCP is unsupported (progressive enhancement). */
export function getModelContext(): ModelContext | null {
  if (
    typeof document !== "undefined" &&
    document.modelContext &&
    typeof document.modelContext.registerTool === "function"
  ) {
    return document.modelContext;
  }
  if (
    typeof navigator !== "undefined" &&
    navigator.modelContext &&
    typeof navigator.modelContext.registerTool === "function"
  ) {
    return navigator.modelContext;
  }
  return null;
}
