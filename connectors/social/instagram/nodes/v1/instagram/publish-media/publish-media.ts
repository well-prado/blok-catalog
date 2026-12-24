// instagram/publish-media@1: Publishes a ready container.
// the Instagram API takes no idempotency key, so a step that has started before does nothing and answers maybe_posted.
import { call, type Ctx } from "../lib/client.ts";

type Input = { accountId: string; containerId: string };
type Output = { status: "posted" | "maybe_posted"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_posted" };
  const { data } = await call(ctx, "POST", `/${encodeURIComponent(input.accountId)}/media_publish`, { json: { creation_id: input.containerId }, write: true });
  return { status: "posted", id: data.id };
}
