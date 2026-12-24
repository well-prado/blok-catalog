// resend/remove-contact@1: Removes a contact.
import { call, type Ctx } from "../lib/client.ts";

type Input = { email: string };
type Output = { deleted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  try {
    await call(ctx, "DELETE", `/contacts/${encodeURIComponent(input.email)}`);
    return { deleted: true };
  } catch (e: any) {
    if (e?.code === "not_found") return { deleted: false };
    throw e;
  }
}
