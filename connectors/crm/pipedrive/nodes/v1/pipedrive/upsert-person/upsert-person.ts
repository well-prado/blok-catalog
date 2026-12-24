// pipedrive/upsert-person@1: finds a person by exact e-mail (GET /api/v2/persons/search) and updates them
// (PATCH /api/v2/persons/{id}), or creates one (POST /api/v2/persons). Searching first is what keeps a retried step from
// creating a second person: a step that runs again finds the person its first start created.
import { type Ctx, EMAIL, call, connection, defined, fail, ownAndCustom } from "../lib/pipedrive.ts";

type Input = { email: string; name?: string; phone?: string; orgId?: number; ownerId?: number; fields?: Record<string, unknown> };
type Output = { status: "created" | "updated" | "existing"; personId: number; name: string | null };

const ERRORS = ["invalid_input", "unauthorized", "forbidden", "provider_rejected", "quota_exceeded", "rate_limited", "upstream_unavailable", "timeout"];

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  connection(ctx);
  const email = input.email.trim().toLowerCase();
  if (!EMAIL.test(email)) throw fail("invalid_input", `"${input.email}" is not an e-mail address`);

  const found = await call(ctx, "GET", "/api/v2/persons/search", ERRORS, {
    query: { term: email, fields: "email", exact_match: true, limit: 1 },
  });
  const person = found?.items?.[0]?.item;
  const changes = defined({
    ...ownAndCustom(input.fields),
    name: input.name,
    phones: input.phone === undefined ? undefined : [{ value: input.phone, primary: true }],
    org_id: input.orgId,
    owner_id: input.ownerId,
  });

  if (person?.id) {
    if (!Object.keys(changes).length) return { status: "existing", personId: person.id, name: person.name ?? null };
    const p = await call(ctx, "PATCH", `/api/v2/persons/${person.id}`, ERRORS, { body: changes });
    return { status: "updated", personId: p?.id ?? person.id, name: p?.name ?? null };
  }
  const p = await call(ctx, "POST", "/api/v2/persons", ERRORS, {
    body: { name: input.name ?? email, ...changes, emails: [{ value: email, primary: true, label: "work" }] },
  });
  return { status: "created", personId: p.id, name: p.name ?? null };
}
