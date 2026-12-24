// bitly/shorten@1: Shortens a link; the same link again answers the same short one.
import { call, type Ctx } from "../lib/client.ts";

type Input = { url: string; domain?: string; groupId?: string };
type Output = { id: string; url: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/shorten", { json: { long_url: input.url, domain: input.domain, group_guid: input.groupId } });
  return { id: data.id, url: data.link };
}
