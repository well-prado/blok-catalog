// google-drive/list-files@1: lists the files a Drive search query matches (files.list), a page at a time.
import { drive, json, type DriveCtx } from "../lib/drive.ts";

type Input = { query?: string; pageSize?: number; pageToken?: string };
type File = { id: string; name: string; mimeType: string; size?: string; modifiedTime?: string; parents?: string[] };
type Output = { files: File[]; nextPageToken?: string };

export default async function execute(input: Input, ctx: DriveCtx): Promise<Output> {
  const params = new URLSearchParams({ fields: "nextPageToken,files(id,name,mimeType,size,modifiedTime,parents)" });
  if (input.query) params.set("q", input.query);
  if (input.pageSize) params.set("pageSize", String(input.pageSize));
  if (input.pageToken) params.set("pageToken", input.pageToken);
  const got = json((await drive(ctx, "GET", `/drive/v3/files?${params}`)).bytes);
  const files: File[] = (got.files ?? []).map((f: any) => ({
    id: f.id,
    name: f.name,
    mimeType: f.mimeType,
    ...(f.size === undefined ? {} : { size: f.size }),
    ...(f.modifiedTime === undefined ? {} : { modifiedTime: f.modifiedTime }),
    ...(f.parents === undefined ? {} : { parents: f.parents }),
  }));
  return got.nextPageToken ? { files, nextPageToken: got.nextPageToken } : { files };
}
