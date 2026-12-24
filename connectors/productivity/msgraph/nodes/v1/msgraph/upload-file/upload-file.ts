// msgraph/upload-file@1: Uploads a file of up to 5 MB to OneDrive or SharePoint, over the one at that path if
// there is one.
import { graph, type GraphCtx as Ctx, item } from "../lib/client.ts";

type Input = {
  user?: string;
  siteId?: string;
  driveId?: string;
  path: string;
  contentBase64: string;
  contentType?: string;
};
type Output = { id: string; name: string; size: number; url: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { body } = await graph(ctx, "PUT", item(ctx, input, input.path, "/content"), {
    bytes: new Uint8Array(Buffer.from(input.contentBase64, "base64")),
    headers: { "content-type": input.contentType ?? "application/octet-stream" },
  });
  return { id: body.id, name: body.name, size: body.size ?? 0, url: body.webUrl ?? "" };
}
