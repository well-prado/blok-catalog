// trello/delete-card@1: Erases a card for good. To archive it, use trello/update-card@1.
import { call, type Ctx } from "../lib/client.ts";

type Input = { cardId: string };
type Output = { deleted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  try {
    await call(ctx, "DELETE", `/1/cards/${encodeURIComponent(input.cardId)}`);
    return { deleted: true };
  } catch (e: any) {
    if (e?.code === "not_found") return { deleted: false };
    throw e;
  }
}
