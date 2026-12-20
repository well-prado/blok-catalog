// google-drive/download-file@1: downloads a file's bytes (files.get with alt=media), as UTF-8 text or as base64.
import { drive, type DriveCtx } from "../lib/drive.ts";

type Input = { fileId: string; encoding?: "text" | "base64" };
type Output = { fileId: string; mimeType: string; encoding: "text" | "base64"; content: string; size: number };

export default async function execute(input: Input, ctx: DriveCtx): Promise<Output> {
  // shortcut: the whole file is held in memory; stream it to storage instead for files of more than a few MB.
  const { bytes, type } = await drive(ctx, "GET", `/drive/v3/files/${encodeURIComponent(input.fileId)}?alt=media`);
  const encoding = input.encoding ?? "text";
  const content = encoding === "base64" ? Buffer.from(bytes).toString("base64") : new TextDecoder().decode(bytes);
  return { fileId: input.fileId, mimeType: type.split(";")[0]!.trim(), encoding, content, size: bytes.length };
}
