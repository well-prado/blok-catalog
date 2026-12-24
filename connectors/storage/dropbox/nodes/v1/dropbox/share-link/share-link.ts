// dropbox/share-link@1: Makes a public link to a file or a folder, or answers the one it already has.
import { call, type Ctx } from "../lib/client.ts";

type Input = { path: string };
type Output = { url: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  try {
    const { data } = await call(ctx, "POST", "/2/sharing/create_shared_link_with_settings", { json: { path: input.path, settings: { audience: "public" } } });
    return { url: data.url };
  } catch (e: any) {
    if (e.code !== "conflict" || !/shared_link_already_exists/.test(e.message)) throw e;
    const { data } = await call(ctx, "POST", "/2/sharing/list_shared_links", { json: { path: input.path, direct_only: true } });
    if (!data.links?.length) throw e;
    return { url: data.links[0].url };
  }
}
