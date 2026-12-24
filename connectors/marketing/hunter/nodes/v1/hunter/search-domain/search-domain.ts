// hunter/search-domain@1: Lists the e-mails Hunter knows at a company's domain, a page at a time.
import { call, type Ctx } from "../lib/client.ts";

type Input = { domain: string; department?: string; limit?: number; offset?: number };
type Output = {
  organization: string | null;
  pattern: string | null;
  emails: { email: string; firstName: string | null; lastName: string | null; position: string | null; confidence: number }[];
  total: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/v2/domain-search", {
    query: { domain: input.domain, department: input.department, limit: input.limit ?? 10, offset: input.offset },
  });
  const emails = (data.data.emails ?? []).map((x: any) => ({
    email: x.value, firstName: x.first_name ?? null, lastName: x.last_name ?? null, position: x.position ?? null, confidence: x.confidence ?? 0,
  }));
  return { organization: data.data.organization ?? null, pattern: data.data.pattern ?? null, emails, total: data.meta?.results ?? emails.length };
}
