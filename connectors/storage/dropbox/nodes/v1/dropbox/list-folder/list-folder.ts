// dropbox/list-folder@1: Lists a folder's files and folders, a page at a time.
import { call, type Ctx } from "../lib/client.ts";

type Input = { path?: string; recursive?: boolean; limit?: number; cursor?: string };
type Output = {
  entries: { type: "file" | "folder" | "deleted"; id: string | null; name: string; path: string; size: number | null; modifiedAt: string | null }[];
  cursor: string;
  more: boolean;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const path = !input.path || input.path === "/" ? "" : input.path;
  const { data } = input.cursor
    ? await call(ctx, "POST", "/2/files/list_folder/continue", { json: { cursor: input.cursor } })
    : await call(ctx, "POST", "/2/files/list_folder", { json: { path, recursive: input.recursive ?? false, limit: input.limit ?? 500 } });
  const entries = data.entries.map((x: any) => ({
    type: x[".tag"], id: x.id ?? null, name: x.name, path: x.path_display, size: x.size ?? null, modifiedAt: x.server_modified ?? null,
  }));
  return { entries, cursor: data.cursor, more: data.has_more };
}
