// gmail/create-label@1: Creates a label. One that is there already is answered, not repeated.
import { gmail, type GmailCtx as Ctx } from "../lib/gmail.ts";

type Input = { name: string };
type Output = { labelId: string; created: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  try {
    const got = await gmail(ctx, "POST", "/gmail/v1/users/me/labels", { name: input.name, labelListVisibility: "labelShow", messageListVisibility: "show" });
    return { labelId: got.id, created: true };
  } catch (e: any) {
    if (e?.code !== "conflict") throw e;
    const { labels = [] } = await gmail(ctx, "GET", "/gmail/v1/users/me/labels");
    const old = labels.find((l: any) => l.name.toLowerCase() === input.name.toLowerCase());
    if (!old) throw e;
    return { labelId: old.id, created: false };
  }
}
