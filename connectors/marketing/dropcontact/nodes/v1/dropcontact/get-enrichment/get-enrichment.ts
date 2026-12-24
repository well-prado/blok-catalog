// dropcontact/get-enrichment@1: Reads an enrichment; done is false while Dropcontact works on it.
import { call, type Ctx } from "../lib/client.ts";

type Input = { requestId: string };
type Output = {
  done: boolean;
  contacts: { emails: { email: string; qualification: string }[]; firstName: string | null; lastName: string | null; job: string | null; phone: string | null; mobilePhone: string | null; linkedin: string | null; company: string | null; website: string | null; ref: string | null }[];
  reason?: string;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/v1/enrich/all/${encodeURIComponent(input.requestId)}`);
  if (!data.success) return { done: false, contacts: [], reason: data.reason ?? "" };
  const contacts = data.data.map((c: any) => ({
    emails: (c.email ?? []).map((x: any) => ({ email: x.email, qualification: x.qualification })), firstName: c.first_name ?? null, lastName: c.last_name ?? null,
    job: c.job ?? null, phone: c.phone ?? null, mobilePhone: c.mobile_phone ?? null, linkedin: c.linkedin ?? null, company: c.company ?? null,
    website: c.website ?? null, ref: c.custom_fields?.ref ?? null,
  }));
  return { done: true, contacts };
}
