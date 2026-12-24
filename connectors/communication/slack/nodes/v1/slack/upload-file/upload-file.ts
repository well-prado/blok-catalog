// slack/upload-file@1: asks Slack for an upload address (files.getUploadURLExternal), sends the bytes there, and
// shares the file (files.completeUploadExternal). Only the last call is seen by people.
// Slack takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  channel: string;
  filename: string;
  contentBase64: string;
  title?: string;
  comment?: string;
  threadTs?: string;
};
type Output = { status: "sent" | "maybe_sent"; fileId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const bytes = Buffer.from(input.contentBase64, "base64");
  if (!bytes.length) throw fail("invalid_input", "contentBase64 holds no bytes");
  const { data } = await call(ctx, "GET", "/files.getUploadURLExternal", { query: { filename: input.filename, length: bytes.length } });
  await call(ctx, "POST", data.upload_url, { body: bytes, headers: { "content-type": "application/octet-stream" } });
  await call(ctx, "POST", "/files.completeUploadExternal", {
    json: {
      files: [{ id: data.file_id, title: input.title ?? input.filename }], channel_id: input.channel, initial_comment: input.comment, thread_ts: input.threadTs,
    },
    write: true,
  });
  return { status: "sent", fileId: data.file_id };
}
