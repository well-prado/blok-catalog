// mcp/list-tools@1: the tools an MCP server offers (initialize, then tools/list, every page). Each tool's
// {name, description, inputSchema} is already the shape llm/chat@1 nodes take in `tools`.
import { withSession, type McpConn } from "../lib/client";

type Input = { timeoutMs?: number };
type Ctx = { connections?: { mcp?: McpConn } };
type Tool = { name: string; title?: string; description?: string; inputSchema: unknown; outputSchema?: unknown; annotations?: unknown };
type Output = { tools: Tool[]; server: { name: string; version: string }; protocolVersion: string };

const MAX_PAGES = 50;

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  return withSession(ctx, input.timeoutMs, async (s) => {
    const tools: Tool[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await s.request("tools/list", cursor ? { cursor } : {});
      for (const t of Array.isArray(res.tools) ? res.tools : []) {
        const tool: Tool = { name: String(t.name), inputSchema: t.inputSchema ?? { type: "object" } };
        if (typeof t.title === "string") tool.title = t.title;
        if (typeof t.description === "string") tool.description = t.description;
        if (t.outputSchema) tool.outputSchema = t.outputSchema;
        if (t.annotations) tool.annotations = t.annotations;
        tools.push(tool);
      }
      cursor = typeof res.nextCursor === "string" && res.nextCursor ? res.nextCursor : undefined;
      if (!cursor) break;
    }
    return { tools, server: s.serverInfo, protocolVersion: s.protocolVersion };
  });
}
