// google-drive/get-file@1: Reads a file's or folder's name, type, size, folder and link.
import { type DriveCtx as Ctx, fileCall, fileOf, FIELDS } from "../lib/drive.ts";

type Input = { fileId: string };
type Output = {
  file: { id: string; name: string; mimeType: string; size: number | null; modifiedTime: string; parents: string[]; url: string; trashed: boolean };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  return { file: fileOf(await fileCall(ctx, "GET", `/${encodeURIComponent(input.fileId)}`, { fields: FIELDS })) };
}
