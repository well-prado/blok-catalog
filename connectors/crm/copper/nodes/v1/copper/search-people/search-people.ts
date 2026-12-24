// copper/search-people@1: Lists people, by e-mail, phone, name or tag.
import { call, type Ctx, personOf } from "../lib/client.ts";

type Input = { emails?: string[]; phone?: string; name?: string; tags?: string[]; limit?: number; page?: number };
type Output = {
  people: { id: string; name: string; title: string | null; companyName: string | null; emails: string[]; phones: string[] }[];
  total: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data, headers } = await call(ctx, "POST", "/people/search", {
    json: { emails: input.emails, phone_number: input.phone, name: input.name, tags: input.tags, page_size: input.limit ?? 20, page_number: input.page ?? 1, sort_by: "name" },
  });
  return { people: data.map(personOf), total: Number(headers.get("x-pw-total") ?? data.length) };
}
