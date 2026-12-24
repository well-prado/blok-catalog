// bluesky/delete-post@1: Deletes a post of the account; one that is not there is fine.
import { call, type Ctx, session, parts } from "../lib/client.ts";

type Input = { uri: string };
type Output = { status: "deleted" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { rkey } = parts(input.uri);
  const { did } = await session(ctx);
  await call(ctx, "POST", "/xrpc/com.atproto.repo.deleteRecord", { json: { repo: did, collection: "app.bsky.feed.post", rkey } });
  return { status: "deleted" };
}
