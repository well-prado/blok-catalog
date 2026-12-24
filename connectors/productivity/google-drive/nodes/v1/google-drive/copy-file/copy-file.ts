// google-drive/copy-file@1: Copies a file, for example a Docs template, with a new name and folder.
// Google Drive takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { type DriveCtx as Ctx, fileCall, fileOf, FIELDS } from "../lib/drive.ts";

type Input = { fileId: string; name?: string; parentId?: string };
type Output = {
  status: "created" | "maybe_created";
  file?: { id: string; name: string; mimeType: string; size: number | null; modifiedTime: string; parents: string[]; url: string; trashed: boolean };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const body = { name: input.name, parents: input.parentId ? [input.parentId] : undefined };
  const got = await fileCall(ctx, "POST", `/${encodeURIComponent(input.fileId)}/copy`, { fields: FIELDS }, body, "; the copy may have been made");
  return { status: "created", file: fileOf(got) };
}
