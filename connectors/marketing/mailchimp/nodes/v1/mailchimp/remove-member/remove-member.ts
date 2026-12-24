// mailchimp/remove-member@1: Archives a person in an audience, keeping their history, or erases them for good.
import { call, type Ctx, memberPath } from "../lib/client.ts";

type Input = { listId: string; email: string; forever?: boolean };
type Output = { deleted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const path = memberPath(input.listId, input.email);
  try {
    await call(ctx, input.forever ? "POST" : "DELETE", input.forever ? `${path}/actions/delete-permanent` : path);
    return { deleted: true };
  } catch (e: any) {
    if (e?.code === "not_found") return { deleted: false };
    throw e;
  }
}
