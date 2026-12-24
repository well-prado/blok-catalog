// affinity/search-people@1: Finds people by name or e-mail, a page at a time.
import { call, type Ctx, personOf } from "../lib/client.ts";

type Input = { term: string; limit?: number; cursor?: string };
type Output = {
  people: { id: string; firstName: string | null; lastName: string | null; email: string | null; emails: string[] }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/persons", { query: { term: input.term, page_size: input.limit ?? 100, page_token: input.cursor } });
  return { people: data.persons.map(personOf), cursor: data.next_page_token ?? null };
}
