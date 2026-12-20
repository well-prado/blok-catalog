// mcp/call-tool@1: calls one tool on an MCP server (initialize, then tools/call). A tool that fails answers
// isError: true with its content: an answer, not an exception, so a model can read it and try again. MCP takes no
// idempotency key, so a step that has started before (ctx.stepStarts > 1) calls nothing and answers maybe_called,
// unless the input says the tool is safe to repeat.
import { withSession, type McpConn } from "../lib/client";

type Input = { name: string; arguments?: Record<string, unknown>; repeatable?: boolean; timeoutMs?: number };
type Ctx = { stepStarts?: number | null; connections?: { mcp?: McpConn } };
type Output = { status: "called" | "maybe_called"; isError: boolean; text: string; content: unknown[]; structuredContent?: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!ctx.connections?.mcp?.url) throw new Error("the mcp connection has no url field");
  if ((ctx.stepStarts ?? 1) > 1 && !input.repeatable) return { status: "maybe_called", isError: false, text: "", content: [] };
  return withSession(ctx, input.timeoutMs, async (s) => {
    const res = await s.request("tools/call", { name: input.name, arguments: input.arguments ?? {} }, true);
    const content: any[] = Array.isArray(res.content) ? res.content : [];
    const out: Output = {
      status: "called",
      isError: res.isError === true,
      text: content.filter((b) => b?.type === "text").map((b) => b.text).join("\n"),
      content,
    };
    if (res.structuredContent !== undefined) out.structuredContent = res.structuredContent;
    return out;
  });
}
