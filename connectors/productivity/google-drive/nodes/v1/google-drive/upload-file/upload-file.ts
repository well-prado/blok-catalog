// google-drive/upload-file@1: uploads a file (files.create, uploadType=multipart: its metadata and its bytes in one
// multipart/related request). Drive takes no idempotency key, so a step that has started before (ctx.stepStarts > 1:
// a crash or timeout after it began) uploads nothing and answers maybe_uploaded.
import { drive, fail, json, type DriveCtx } from "../drive.ts";

type Input = { name: string; mimeType: string; content: string; encoding?: "text" | "base64"; parentId?: string };
type Output = { status: "uploaded" | "maybe_uploaded"; name: string; fileId?: string; mimeType?: string };

export default async function execute(input: Input, ctx: DriveCtx): Promise<Output> {
  if (!ctx.connections?.drive?.accessToken) throw new Error("the drive connection has no accessToken field");
  // It becomes a part header: a line break would let the caller write headers of its own.
  if (/[\r\n]/.test(input.mimeType)) throw fail("google_drive_refused", "mimeType must be one line");
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_uploaded", name: input.name };

  const media = input.encoding === "base64" ? Buffer.from(input.content, "base64") : input.content;
  const meta = { name: input.name, mimeType: input.mimeType, ...(input.parentId ? { parents: [input.parentId] } : {}) };
  const boundary = `blok-${crypto.randomUUID()}`;
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n`,
    `--${boundary}\r\nContent-Type: ${input.mimeType}\r\n\r\n`,
    media,
    `\r\n--${boundary}--`,
  ]);
  const got = json(
    (
      await drive(ctx, "POST", "/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType", {
        body,
        type: `multipart/related; boundary=${boundary}`,
        maybe: "; the file may have been uploaded",
      })
    ).bytes,
  );
  return { status: "uploaded", fileId: got.id, name: got.name ?? input.name, mimeType: got.mimeType ?? input.mimeType };
}
