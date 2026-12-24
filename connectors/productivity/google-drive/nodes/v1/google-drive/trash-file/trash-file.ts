// google-drive/trash-file@1: Moves a file or folder to the trash, or back. Drive empties the trash after 30 days.
import { type DriveCtx as Ctx, fileCall } from "../lib/drive.ts";

type Input = { fileId: string; restore?: boolean };
type Output = { trashed: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { trashed } = await fileCall(ctx, "PATCH", `/${encodeURIComponent(input.fileId)}`, { fields: "trashed" }, { trashed: !input.restore });
  return { trashed: Boolean(trashed) };
}
