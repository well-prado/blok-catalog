// dropbox/list-changes@1: Lists what changed in a folder since a cursor, for a workflow that runs on a schedule or
// by a webhook. The first run answers nothing and the cursor to keep.
import { call, type Ctx } from "../lib/client.ts";

type Input = { cursor?: string; path?: string };
type Output = {
  changes: { kind: "file" | "folder" | "deleted"; path: string; name: string; id: string | null; size: number | null; modifiedAt: string | null }[];
  cursor: string;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!input.cursor) {
    const { data } = await call(ctx, "POST", "/2/files/list_folder/get_latest_cursor", { json: { path: input.path === "/" ? "" : (input.path ?? ""), recursive: true } });
    return { changes: [], cursor: data.cursor };
  }
  const changes: Output["changes"] = [];
  let cursor = input.cursor;
  for (let more = true; more; ) {
    const { data } = await call(ctx, "POST", "/2/files/list_folder/continue", { json: { cursor } });
    for (const x of data.entries)
      changes.push({ kind: x[".tag"], path: x.path_display ?? x.path_lower ?? "", name: x.name, id: x.id ?? null, size: x.size ?? null, modifiedAt: x.server_modified ?? null });
    cursor = data.cursor;
    more = data.has_more;
  }
  return { changes, cursor };
}
