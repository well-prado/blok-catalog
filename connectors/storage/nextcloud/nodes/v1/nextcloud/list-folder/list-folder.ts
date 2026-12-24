// nextcloud/list-folder@1: PROPFIND with Depth 1. The first response is the folder itself.
import { call, type Ctx, davPath } from "../lib/client.ts";

type Input = { path?: string };
type Output = {
  items: { name: string; path: string; folder: boolean; bytes: number | null; contentType: string | null; modifiedAt: string | null }[];
};

const ASK = '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:getlastmodified/><d:getcontentlength/><d:getcontenttype/><d:resourcetype/></d:prop></d:propfind>';
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const plain = (x: string) => x.replace(/&(amp|lt|gt|quot|apos);/g, (_, k) => ENTITIES[k]!);

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const root = davPath(ctx, "");
  const { bytes } = await call(ctx, "PROPFIND", davPath(ctx, input.path ?? ""), { body: ASK, headers: { depth: "1", "content-type": "application/xml" } });
  const xml = new TextDecoder().decode(bytes);
  const items = [...xml.matchAll(/<d:response>([\s\S]*?)<\/d:response>/g)].slice(1).map(([, r]) => {
    const tag = (name: string) => new RegExp(`<d:${name}>([^<]*)<`).exec(r!)?.[1];
    const href = plain(tag("href") ?? "");
    const path = decodeURIComponent(href.slice(href.indexOf(root) + root.length)).replace(/\/$/, "");
    const modified = tag("getlastmodified");
    return {
      name: path.split("/").pop()!, path, folder: /<d:collection/.test(r!), bytes: tag("getcontentlength") ? Number(tag("getcontentlength")) : null,
      contentType: tag("getcontenttype") ?? null, modifiedAt: modified ? new Date(modified).toISOString() : null,
    };
  });
  return { items };
}
