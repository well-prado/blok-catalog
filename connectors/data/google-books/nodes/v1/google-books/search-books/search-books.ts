// google-books/search-books@1: Searches books.
import { call, type Ctx, bookOf } from "../lib/client.ts";

type Input = { query: string; language?: string; newest?: boolean; limit?: number; start?: number };
type Output = {
  books: { id: string; title: string; subtitle: string | null; authors: string[]; publisher: string | null; publishedAt: string | null; description: string | null; isbn: string | null; pages: number | null; categories: string[]; language: string; thumbnailUrl: string | null; infoUrl: string }[];
  total: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/volumes", {
    query: { q: input.query, langRestrict: input.language, orderBy: input.newest ? "newest" : undefined, maxResults: input.limit ?? 10, startIndex: input.start },
  });
  return { books: (data.items ?? []).map(bookOf), total: data.totalItems ?? 0 };
}
