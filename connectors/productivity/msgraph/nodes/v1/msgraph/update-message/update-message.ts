// msgraph/update-message@1: Marks an email read, flags it, sets its categories, or moves it to another folder.
import { graph, mailbox, fail, type GraphCtx as Ctx } from "../lib/client.ts";

type Input = {
  user?: string;
  messageId: string;
  isRead?: boolean;
  flagged?: boolean;
  categories?: string[];
  moveTo?: string;
};
type Output = { messageId: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const path = `${mailbox(ctx, input.user)}/messages/${encodeURIComponent(input.messageId)}`;
  const flag = input.flagged === undefined ? undefined : { flagStatus: input.flagged ? "flagged" : "notFlagged" };
  const changes = { isRead: input.isRead, flag, categories: input.categories };
  const some = Object.values(changes).some((x) => x !== undefined);
  if (!some && !input.moveTo) throw fail("invalid_input", "nothing to change was given");
  if (some) await graph(ctx, "PATCH", path, { body: changes });
  if (!input.moveTo) return { messageId: input.messageId };
  const { body } = await graph(ctx, "POST", `${path}/move`, { body: { destinationId: input.moveTo }, maybe: "; the message may have moved" });
  return { messageId: body.id };
}
