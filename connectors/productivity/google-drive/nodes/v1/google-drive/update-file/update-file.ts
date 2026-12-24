// google-drive/update-file@1: Renames a file or folder, moves it to another folder, or changes its description.
import { fail, type DriveCtx as Ctx, fileCall, fileOf, FIELDS } from "../lib/drive.ts";

type Input = { fileId: string; name?: string; folderId?: string; description?: string };
type Output = {
  file: { id: string; name: string; mimeType: string; size: number | null; modifiedTime: string; parents: string[]; url: string; trashed: boolean };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const path = `/${encodeURIComponent(input.fileId)}`;
  if (input.name === undefined && input.folderId === undefined && input.description === undefined) throw fail("invalid_input", "nothing to change was given");
  const move: Record<string, string> = {};
  if (input.folderId !== undefined) {
    const { parents = [] } = await fileCall(ctx, "GET", path, { fields: "parents" });
    if (!parents.includes(input.folderId)) Object.assign(move, { addParents: input.folderId, ...(parents.length ? { removeParents: parents.join(",") } : {}) });
  }
  return { file: fileOf(await fileCall(ctx, "PATCH", path, { fields: FIELDS, ...move }, { name: input.name, description: input.description })) };
}
