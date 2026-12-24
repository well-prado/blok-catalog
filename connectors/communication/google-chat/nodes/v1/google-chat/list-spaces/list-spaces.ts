// google-chat/list-spaces@1: Lists the spaces the token can see.
import { call, type Ctx } from "../lib/client.ts";

type Input = { limit?: number; pageToken?: string };
type Output = { spaces: { id: string; name: string; kind: string }[]; nextPageToken: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/v1/spaces", { query: { pageSize: input.limit ?? 100, pageToken: input.pageToken } });
  return { spaces: (data.spaces ?? []).map((x: any) => ({ id: x.name, name: x.displayName ?? "", kind: x.spaceType ?? "" })), nextPageToken: data.nextPageToken || null };
}
