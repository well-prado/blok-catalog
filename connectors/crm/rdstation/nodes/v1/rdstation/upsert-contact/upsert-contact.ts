// rdstation/upsert-contact@1: creates or updates a contact by e-mail (PATCH /platform/contacts/email:{email}) with the
// OAuth access token. The same PATCH twice leaves the same contact, so a retried step is safe.
import { type Ctx, EMAIL, base, call, connection, fail } from "../lib/rdstation.ts";

type Input = {
  email: string;
  name?: string;
  jobTitle?: string;
  bio?: string;
  website?: string;
  phone?: string;
  mobilePhone?: string;
  city?: string;
  state?: string;
  country?: string;
  tags?: string[];
  customFields?: Record<string, unknown>;
};
type Output = { uuid: string; email: string; name: string | null; tags: string[] };

const ERRORS = ["invalid_input", "unauthorized", "forbidden", "conflict", "provider_rejected", "rate_limited", "upstream_unavailable", "timeout"];

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = connection(ctx, "accessToken");
  const email = input.email.trim().toLowerCase();
  if (!EMAIL.test(email)) throw fail("invalid_input", `"${input.email}" is not an e-mail address`);
  for (const k of Object.keys(input.customFields ?? {}))
    if (!/^cf_[a-z0-9_]+$/.test(k)) throw fail("invalid_input", `custom field "${k}" must be an RD API identifier starting with cf_`);

  const body = Object.fromEntries(
    Object.entries({
      ...(input.customFields ?? {}),
      name: input.name,
      job_title: input.jobTitle,
      bio: input.bio,
      website: input.website,
      personal_phone: input.phone,
      mobile_phone: input.mobilePhone,
      city: input.city,
      state: input.state,
      country: input.country,
      tags: input.tags,
    }).filter(([, v]) => v !== undefined),
  );
  const c = await call(
    `${base(conn)}/platform/contacts/email:${encodeURIComponent(email)}`,
    {
      method: "PATCH",
      headers: { authorization: `Bearer ${conn.accessToken}`, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(body),
    },
    ERRORS,
  );
  return { uuid: String(c?.uuid ?? ""), email: c?.email ?? email, name: c?.name ?? null, tags: Array.isArray(c?.tags) ? c.tags : [] };
}
