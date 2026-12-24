// google-books/get-book@1: Reads one book, with its whole description.
import { call, type Ctx, bookOf } from "../lib/client.ts";

type Input = { id: string };
type Output = {
  book: { id: string; title: string; subtitle: string | null; authors: string[]; publisher: string | null; publishedAt: string | null; description: string | null; isbn: string | null; pages: number | null; categories: string[]; language: string; thumbnailUrl: string | null; infoUrl: string };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  return { book: bookOf((await call(ctx, "GET", `/volumes/${encodeURIComponent(input.id)}`)).data) };
}
