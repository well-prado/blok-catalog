// youtube/upload-video@1: Uploads a video, 10 MB at most, with its title, description and tags.
// YouTube takes no idempotency key, so a step that has started before does nothing and answers maybe_uploaded.
import { call, fail, type Ctx, signedIn } from "../lib/client.ts";

type Input = {
  contentBase64: string;
  mimeType?: string;
  title: string;
  description?: string;
  tags?: string[];
  categoryId?: string;
  privacy?: "private" | "unlisted" | "public";
  publishAt?: string;
  madeForKids?: boolean;
  notifySubscribers?: boolean;
};
type Output = { status: "uploaded" | "maybe_uploaded"; videoId?: string; url?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_uploaded" };
  signedIn(ctx, true);
  const type = input.mimeType ?? "video/mp4";
  if (/[\r\n]/.test(type)) throw fail("invalid_input", "mimeType must be one line");
  const privacyStatus = input.publishAt ? "private" : (input.privacy ?? "private");
  const meta = {
    snippet: { title: input.title, description: input.description, tags: input.tags, categoryId: input.categoryId ?? "22" },
    status: { privacyStatus, publishAt: input.publishAt, selfDeclaredMadeForKids: input.madeForKids ?? false },
  };
  const boundary = `blok-${crypto.randomUUID()}`;
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: ${type}\r\n\r\n`,
    Buffer.from(input.contentBase64, "base64"), `\r\n--${boundary}--`,
  ]);
  const { data } = await call(ctx, "POST", "/upload/youtube/v3/videos", {
    query: { uploadType: "multipart", part: "snippet,status", notifySubscribers: input.notifySubscribers }, body,
    headers: { "content-type": `multipart/related; boundary=${boundary}` }, write: true,
  });
  return { status: "uploaded", videoId: data.id, url: `https://www.youtube.com/watch?v=${data.id}` };
}
