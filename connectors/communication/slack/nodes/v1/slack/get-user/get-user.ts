// slack/get-user@1: Reads a person by id or by email: use their id as the channel of send-message to write to
// them.
import { call, fail, type Ctx, userOf } from "../lib/client.ts";

type Input = { userId?: string; email?: string };
type Output = {
  user: { id: string; name: string; realName: string | null; email: string | null; isBot: boolean; deleted: boolean; timezone: string | null };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((input.userId === undefined) === (input.email === undefined)) throw fail("invalid_input", "give userId or email, one of them");
  const { data } = input.email === undefined
    ? await call(ctx, "GET", "/users.info", { query: { user: input.userId } })
    : await call(ctx, "GET", "/users.lookupByEmail", { query: { email: input.email } });
  return { user: userOf(data.user) };
}
