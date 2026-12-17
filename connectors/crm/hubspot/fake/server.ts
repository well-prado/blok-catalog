// A fake HubSpot CRM v3 API (contacts batch upsert by email, contact read, deal create) on the shared fake-http kit.
// Run alone: bun fake/server.ts   (prints its URL and token: bind them as the hubspot connection's apiBase and token)
// Errors follow HubSpot's documented shape: {status: "error", message, correlationId, category} (a 429 adds
// errorType RATE_LIMIT and policyName).
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_TOKEN = "fake-hubspot-token";
export const CONTACT_PROPS = ["email", "firstname", "lastname", "phone", "company", "lifecyclestage"];
export const DEAL_PROPS = ["dealname", "amount", "dealstage", "pipeline", "closedate"];
export const CREATED = "2026-01-01T00:00:00.000Z";
export const UPDATED = "2026-01-02T00:00:00.000Z";
const DEFAULT_PROPS = ["createdate", "email", "firstname", "hs_object_id", "lastmodifieddate", "lastname"];

type Obj = { id: string; properties: Record<string, string | null>; createdAt: string; updatedAt: string; archived: boolean; contactIds?: string[] };

const error = (status: number, category: string, message: string, extra: object = {}) =>
  Response.json({ status: "error", message, correlationId: "00000000-fake-0000-0000-000000000000", category, ...extra }, { status });
const invalid = (name: string, error_: string, message: string) =>
  error(400, "VALIDATION_ERROR", `Property values were not valid: ${JSON.stringify([{ isValid: false, message, error: error_, name }])}`);
const unknownProp = (props: object, known: string[]) => Object.keys(props).find((k) => !known.includes(k));
const notFound = () => error(404, "OBJECT_NOT_FOUND", "Object not found.  objectId are usually numeric.");

export function startFakeHubSpot() {
  const contacts = new Map<string, Obj>();
  const deals = new Map<string, Obj>();
  let nextId = 101;
  let limited = false;
  const make = (properties: Record<string, string | null>) => {
    const id = String(nextId++);
    return { id, properties: { ...properties, hs_object_id: id, createdate: CREATED }, createdAt: CREATED, updatedAt: CREATED, archived: false };
  };

  const http = startFakeHttp((req) => {
    if (limited) {
      limited = false;
      return Response.json(
        { status: "error", message: "You have reached your secondly limit.", errorType: "RATE_LIMIT", correlationId: "fake", policyName: "SECONDLY" },
        { status: 429 },
      );
    }
    if (req.headers.get("authorization") !== `Bearer ${FAKE_TOKEN}`)
      return error(401, "INVALID_AUTHENTICATION", "Authentication credentials not found. This API supports OAuth 2.0 authentication and you can find more details at https://developers.hubspot.com/docs/methods/auth/oauth-overview");
    const body = req.body ?? {};

    if (req.method === "POST" && req.path === "/crm/v3/objects/contacts/batch/upsert") {
      const results = [];
      for (const input of body.inputs ?? []) {
        if (input.idProperty !== "email") return error(400, "VALIDATION_ERROR", "idProperty must be a unique property, such as email");
        const email = String(input.id ?? "").toLowerCase();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return invalid("email", "INVALID_EMAIL", `Email address ${input.id} is invalid`);
        const bad = unknownProp(input.properties ?? {}, CONTACT_PROPS);
        if (bad) return invalid(bad, "PROPERTY_DOESNT_EXIST", `Property "${bad}" does not exist`);
        const found = [...contacts.values()].find((x) => x.properties.email === email);
        const c: Obj = found ?? make({ email });
        if (found) c.updatedAt = UPDATED;
        else contacts.set(c.id, c);
        Object.assign(c.properties, input.properties, { email, lastmodifieddate: c.updatedAt });
        results.push({ ...c, new: !found });
      }
      return Response.json({ status: "COMPLETE", results, startedAt: CREATED, completedAt: CREATED });
    }

    const get = /^\/crm\/v3\/objects\/contacts\/([^/]+)$/.exec(req.path);
    if (req.method === "GET" && get) {
      const key = decodeURIComponent(get[1]!);
      const c = req.query.get("idProperty") === "email"
        ? [...contacts.values()].find((x) => x.properties.email === key.toLowerCase())
        : contacts.get(key);
      if (!c) return notFound();
      const asked = req.query.getAll("properties").flatMap((p) => p.split(",")).filter(Boolean);
      const names = asked.length ? asked : DEFAULT_PROPS.filter((k) => k in c.properties);
      const properties = Object.fromEntries(names.map((k) => [k, c.properties[k] ?? null]));
      return Response.json({ id: c.id, properties, createdAt: c.createdAt, updatedAt: c.updatedAt, archived: c.archived });
    }

    if (req.method === "POST" && req.path === "/crm/v3/objects/deals") {
      const props = body.properties ?? {};
      const bad = unknownProp(props, DEAL_PROPS);
      if (bad) return invalid(bad, "PROPERTY_DOESNT_EXIST", `Property "${bad}" does not exist`);
      if (!props.dealname) return invalid("dealname", "REQUIRED_PROPERTY", "dealname is required");
      const contactIds: string[] = [];
      for (const a of body.associations ?? []) {
        if (!contacts.has(a?.to?.id) || a?.types?.[0]?.associationTypeId !== 3)
          return error(400, "VALIDATION_ERROR", `One or more associations are invalid: contact ${a?.to?.id}`);
        contactIds.push(a.to.id);
      }
      const d = { ...make(props), contactIds };
      deals.set(d.id, d);
      const { contactIds: _, ...shown } = d;
      return Response.json(shown, { status: 201 });
    }
    return error(404, "OBJECT_NOT_FOUND", "Not found");
  });

  return {
    ...http,
    contacts,
    deals,
    limit: () => void (limited = true), // the next request answers 429
    reset: () => {
      http.reset();
      contacts.clear();
      deals.clear();
      nextId = 101;
      limited = false;
    },
  };
}

if (import.meta.main) {
  const fake = startFakeHubSpot();
  console.log(`fake HubSpot on ${fake.url}  (token: ${FAKE_TOKEN})`);
}
