// imgbb/upload-image@1: Uploads an image, or copies one from an address, and answers its public address.
// ImgBB takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { contentBase64?: string; imageUrl?: string; name?: string; expiresInSeconds?: number };
type Output = {
  status: "created" | "maybe_created";
  imageId?: string;
  url?: string;
  pageUrl?: string;
  thumbnailUrl?: string | null;
  deleteUrl?: string;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  if (!input.contentBase64 === !input.imageUrl) throw fail("invalid_input", "give contentBase64 or imageUrl, one of them");
  const image = input.imageUrl ?? input.contentBase64!.replace(/^data:[^,]*,/, "");
  const { data: { data } } = await call(ctx, "POST", "/upload", { query: { expiration: input.expiresInSeconds }, form: { image, name: input.name }, write: true });
  return { status: "created", imageId: data.id, url: data.url, pageUrl: data.url_viewer, thumbnailUrl: data.thumb?.url ?? null, deleteUrl: data.delete_url };
}
