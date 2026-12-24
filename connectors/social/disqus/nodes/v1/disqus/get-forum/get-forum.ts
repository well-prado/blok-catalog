// disqus/get-forum@1: Reads a site's settings page: its name and address.
import { call, type Ctx } from "../lib/client.ts";

type Input = { forum: string };
type Output = { forum: string; name: string; url: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/forums/details.json", { query: { forum: input.forum } });
  return { forum: data.response.id, name: data.response.name, url: data.response.url ?? null };
}
