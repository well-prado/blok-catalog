// rdstation/conversion@1: records a lead's conversion event (POST /platform/conversions?api_key=..., event_type
// CONVERSION). RD takes no idempotency key, so a step that has started before (ctx.stepStarts > 1) sends nothing and
// answers maybe_sent. The public API key travels only in the query string, never in an error.
import { type Ctx, EMAIL, base, call, connection, fail } from "../lib/rdstation.ts";

type Input = {
  conversionIdentifier: string;
  email: string;
  name?: string;
  jobTitle?: string;
  phone?: string;
  mobilePhone?: string;
  companyName?: string;
  city?: string;
  state?: string;
  country?: string;
  tags?: string[];
  trafficSource?: string;
  customFields?: Record<string, unknown>;
  legalBases?: { category: "communications"; type: "consent" | "pre_existent_contract" | "legitimate_interest" | "judicial_process" | "vital_interest" | "public_interest"; status: "granted" | "declined" }[];
};
type Output = { status: "sent" | "maybe_sent"; eventUuid?: string };

const ERRORS = ["invalid_input", "unauthorized", "forbidden", "provider_rejected", "rate_limited", "upstream_unavailable", "timeout"];

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = connection(ctx, "apiKey");
  const email = input.email.trim().toLowerCase();
  if (!EMAIL.test(email)) throw fail("invalid_input", `"${input.email}" is not an e-mail address`);
  for (const k of Object.keys(input.customFields ?? {}))
    if (!/^cf_[a-z0-9_]+$/.test(k)) throw fail("invalid_input", `custom field "${k}" must be an RD API identifier starting with cf_`);
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };

  const payload = Object.fromEntries(
    Object.entries({
      ...(input.customFields ?? {}),
      conversion_identifier: input.conversionIdentifier,
      email,
      name: input.name,
      job_title: input.jobTitle,
      personal_phone: input.phone,
      mobile_phone: input.mobilePhone,
      company_name: input.companyName,
      city: input.city,
      state: input.state,
      country: input.country,
      tags: input.tags,
      traffic_source: input.trafficSource,
      legal_bases: input.legalBases,
    }).filter(([, v]) => v !== undefined),
  );
  const url = new URL(`${base(conn)}/platform/conversions`);
  url.searchParams.set("api_key", conn.apiKey!);
  const body = await call(
    url.toString(),
    { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ event_type: "CONVERSION", event_family: "CDP", payload }) },
    ERRORS,
  );
  return typeof body?.event_uuid === "string" ? { status: "sent", eventUuid: body.event_uuid } : { status: "sent" };
}
