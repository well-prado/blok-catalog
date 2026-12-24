// sendy/unsubscribe@1: Takes somebody off a list; they stay in it as unsubscribed.
import { call, type Ctx, lineOf, refuse } from "../lib/client.ts";

type Input = { listId: string; email: string };
type Output = { unsubscribed: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const line = lineOf((await call(ctx, "POST", "/unsubscribe", { form: { list: input.listId, email: input.email } })).bytes);
  if (!/^(1|true)$/i.test(line)) throw refuse(line);
  return { unsubscribed: true };
}
