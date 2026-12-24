// clickup/list-lists@1: Lists a space's lists, the ones in folders too.
import { call, type Ctx } from "../lib/client.ts";

type Input = { spaceId: string };
type Output = { lists: { id: string; name: string; folder: string | null }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const space = `/space/${encodeURIComponent(input.spaceId)}`;
  const { data: loose } = await call(ctx, "GET", `${space}/list`, { query: { archived: false } });
  const { data: kept } = await call(ctx, "GET", `${space}/folder`, { query: { archived: false } });
  const inFolders = kept.folders.flatMap((f: any) => (f.lists ?? []).map((l: any) => ({ id: l.id, name: l.name, folder: f.name })));
  return { lists: [...loose.lists.map((l: any) => ({ id: l.id, name: l.name, folder: null })), ...inFolders] };
}
