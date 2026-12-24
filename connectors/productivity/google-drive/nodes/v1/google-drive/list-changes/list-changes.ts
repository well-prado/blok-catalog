// google-drive/list-changes@1: Lists the files added or changed since a point in time, for a workflow that runs on
// a schedule.
import { type DriveCtx as Ctx, fileCall, fileOf, FIELDS } from "../lib/drive.ts";

type Input = { cursor?: string; folderId?: string };
type Output = {
  files: { id: string; name: string; mimeType: string; size: number | null; modifiedTime: string; parents: string[]; url: string; trashed: boolean }[];
  removedIds: string[];
  cursor: string;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const changes = (path: string, query: Record<string, string>) => fileCall(ctx, "GET", path, query, undefined, "", "/drive/v3/changes");
  if (!input.cursor) return { files: [], removedIds: [], cursor: String((await changes("/startPageToken", {})).startPageToken) };
  const seen = new Map<string, any>();
  let pageToken: string | undefined = input.cursor;
  let cursor = input.cursor;
  while (pageToken) {
    const got: any = await changes("", { pageToken, fields: `nextPageToken,newStartPageToken,changes(fileId,removed,file(${FIELDS}))`, includeItemsFromAllDrives: "true" });
    for (const x of got.changes ?? []) if (x.fileId) seen.set(x.fileId, x);
    cursor = got.newStartPageToken ?? cursor;
    pageToken = got.nextPageToken;
  }
  const all = [...seen.values()];
  const files = all.filter((x) => !x.removed && x.file).map((x) => fileOf(x.file));
  return { files: files.filter((f) => !input.folderId || f.parents.includes(input.folderId)), removedIds: all.filter((x) => x.removed).map((x) => x.fileId), cursor };
}
