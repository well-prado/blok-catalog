// notion/get-page@1: Reads a page's title and properties. Its text comes from get-blocks.
import { call, type Ctx, pageOf } from "../lib/client.ts";

type Input = { pageId: string };
type Output = {
  page: { id: string; title: string; url: string; parent: unknown; properties: unknown; createdAt: string; updatedAt: string; archived: boolean };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/v1/pages/${encodeURIComponent(input.pageId)}`);
  return { page: pageOf(data) };
}
