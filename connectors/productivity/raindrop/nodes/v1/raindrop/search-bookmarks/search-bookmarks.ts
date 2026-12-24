// raindrop/search-bookmarks@1: Lists or searches bookmarks, a page at a time.
import { call, type Ctx, bookmarkOf } from "../lib/client.ts";

type Input = {
  collectionId?: number;
  search?: string;
  sort?: "-created" | "created" | "score" | "title" | "-title" | "domain" | "-domain";
  limit?: number;
  page?: number;
};
type Output = {
  bookmarks: { id: string; url: string; title: string; excerpt: string; note: string; tags: string[]; type: string; collectionId: string; createdAt: string }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/raindrops/${input.collectionId ?? 0}`, { query: { search: input.search, sort: input.sort, perpage: input.limit ?? 25, page: input.page } });
  return { bookmarks: data.items.map(bookmarkOf) };
}
