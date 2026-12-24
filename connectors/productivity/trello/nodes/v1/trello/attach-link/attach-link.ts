// trello/attach-link@1: Attaches a link, or a public file by its address, to a card.
// Trello takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = { cardId: string; url: string; name?: string; cover?: boolean };
type Output = { status: "created" | "maybe_created"; attachmentId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", `/1/cards/${encodeURIComponent(input.cardId)}/attachments`, { json: { url: input.url, name: input.name, setCover: input.cover }, write: true });
  return { status: "created", attachmentId: data.id };
}
