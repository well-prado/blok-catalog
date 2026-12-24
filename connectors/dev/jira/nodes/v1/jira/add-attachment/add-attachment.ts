// jira/add-attachment@1: Attaches a file, 10 MB at most, to an issue.
// Jira takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, issuePath } from "../lib/client.ts";

type Input = { issueKey: string; filename: string; contentBase64: string };
type Output = { status: "created" | "maybe_created"; attachmentId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const body = new FormData();
  body.set("file", new Blob([Buffer.from(input.contentBase64, "base64")]), input.filename);
  const { data } = await call(ctx, "POST", `${issuePath(input.issueKey)}/attachments`, { body, headers: { "x-atlassian-token": "no-check" }, write: true });
  return { status: "created", attachmentId: String(data[0].id) };
}
