// msgraph/list-files@1: Lists a folder's files and folders in OneDrive or SharePoint, a page at a time.
import { graph, type GraphCtx as Ctx, item, nextPage, pageOr } from "../lib/client.ts";

type Input = { user?: string; siteId?: string; driveId?: string; folder?: string; limit?: number; cursor?: string };
type Output = {
  files: { id: string; name: string; type: "file" | "folder"; size: number; url: string; modifiedAt: string }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const first = `${item(ctx, input, input.folder ?? "", "/children")}?$top=${input.limit ?? 100}`;
  const { body } = await graph(ctx, "GET", pageOr(input.cursor, first));
  const files = body.value.map((f: any) => ({
    id: f.id, name: f.name, type: f.folder ? "folder" : "file", size: f.size ?? 0, url: f.webUrl ?? "", modifiedAt: f.lastModifiedDateTime ?? "",
  }));
  return { files, cursor: nextPage(body) };
}
