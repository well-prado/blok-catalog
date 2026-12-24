// linkedin/get-profile@1: Answers who the access token belongs to, with the author URN create-post takes (needs
// the openid and profile scopes).
import { call, type Ctx } from "../lib/client.ts";

type Input = {  };
type Output = { author: string; name: string; email: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/v2/userinfo");
  return { author: `urn:li:person:${data.sub}`, name: data.name ?? "", email: data.email ?? null };
}
