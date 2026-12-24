// emelia/block-email@1: Never writes to an address, or a whole domain, again.
import { call, type Ctx } from "../lib/client.ts";

type Input = { email: string };
type Output = { status: "blocked" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "POST", "/emails/blacklists/contact", { json: { email: input.email } });
  return { status: "blocked" };
}
