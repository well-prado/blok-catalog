// jira/add-comment@1: Comments on an issue, in plain text.
// Jira takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, issuePath, toAdf } from "../lib/client.ts";

type Input = { issueKey: string; body: string };
type Output = { status: "created" | "maybe_created"; commentId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", `${issuePath(input.issueKey)}/comment`, { json: { body: toAdf(input.body) }, write: true });
  return { status: "created", commentId: String(data.id) };
}
