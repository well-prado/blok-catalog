// apollo/search-contacts@1: Finds contacts your team already has.
import { call, type Ctx, personOf } from "../lib/client.ts";

type Input = { keywords?: string; stageIds?: string[]; page?: number; limit?: number };
type Output = {
  contacts: { id: string; name: string | null; title: string | null; email: string | null; emailStatus: string | null; linkedinUrl: string | null; city: string | null; country: string | null; company: string | null }[];
  total: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/contacts/search", { json: { q_keywords: input.keywords, contact_stage_ids: input.stageIds, page: input.page, per_page: input.limit } });
  return { contacts: data.contacts.map(personOf), total: data.pagination?.total_entries ?? data.contacts.length };
}
