// msgraph/download-file@1: Downloads a file of up to 5 MB from OneDrive or SharePoint.
import { graph, fail, type GraphCtx as Ctx, item } from "../lib/client.ts";

type Input = { user?: string; siteId?: string; driveId?: string; path: string };
type Output = { filename: string; contentType: string; size: number; contentBase64: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { bytes, headers } = await graph(ctx, "GET", item(ctx, input, input.path, "/content"));
  if (bytes.length > 5_242_880) throw fail("provider_rejected", `the file has ${bytes.length} bytes; this node answers up to 5 MB`);
  return {
    filename: input.path.split("/").filter(Boolean).at(-1)!, contentType: headers.get("content-type") ?? "", size: bytes.length,
    contentBase64: Buffer.from(bytes).toString("base64"),
  };
}
