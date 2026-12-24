// google-drive/create-folder@1: Creates a folder. With reuse, one of that name already in the same place is
// answered instead.
import { type DriveCtx as Ctx, fileCall } from "../lib/drive.ts";

type Input = { name: string; parentId?: string; reuse?: boolean };
type Output = { status: "created" | "found" | "maybe_created"; folderId?: string; url?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!input.reuse && (ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const mimeType = "application/vnd.google-apps.folder";
  if (input.reuse) {
    const quoted = (x: string) => `'${x.replace(/[\\']/g, "\\$&")}'`;
    const q = `name = ${quoted(input.name)} and mimeType = '${mimeType}' and ${quoted(input.parentId ?? "root")} in parents and trashed = false`;
    const old = (await fileCall(ctx, "GET", "", { q, fields: "files(id,webViewLink)", includeItemsFromAllDrives: "true" })).files?.[0];
    if (old) return { status: "found", folderId: old.id, url: old.webViewLink };
  }
  const body = { name: input.name, mimeType, parents: input.parentId ? [input.parentId] : undefined };
  const got = await fileCall(ctx, "POST", "", { fields: "id,webViewLink" }, body, "; the folder may have been created");
  return { status: "created", folderId: got.id, url: got.webViewLink };
}
