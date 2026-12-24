// whatsapp-cloud/upload-media@1: Uploads a file, 10 MB at most, and answers the id send-media takes. WhatsApp
// keeps it 30 days.
import { call, connection, type Ctx } from "../lib/client.ts";

type Input = { contentBase64: string; mimeType: string; filename?: string };
type Output = { mediaId: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const body = new FormData();
  body.set("messaging_product", "whatsapp");
  body.set("type", input.mimeType);
  body.set("file", new Blob([Buffer.from(input.contentBase64, "base64")], { type: input.mimeType }), input.filename ?? "file");
  const { data } = await call(ctx, "POST", `/${encodeURIComponent(connection(ctx).phoneNumberId!)}/media`, { body });
  return { mediaId: data.id };
}
