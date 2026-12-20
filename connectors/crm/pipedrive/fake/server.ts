// A fake Pipedrive API v1 (persons search/create/update, deals create) on the shared fake-http kit, for this
// connector's tests. Run alone: bun fake/server.ts   (prints its URL and token: bind them as apiBase and apiToken)
// Answers follow Pipedrive's documented shape: {success: true, data} or {success: false, error, error_info, errorCode}.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_TOKEN = "fake-pipedrive-token";
export const FAKE_ADD_TIME = "2026-12-20 12:00:00";

const refuse = (status: number, error: string) =>
  Response.json({ success: false, error, error_info: "Please check developers.pipedrive.com for more information about Pipedrive API.", errorCode: status, data: null }, { status });
const ok = (data: unknown, status = 200) => Response.json({ success: true, data }, { status });

type Person = { id: number; name: string; emails: string[]; phones: string[]; org_id: number | null; owner_id: number | null; custom: Record<string, unknown> };

export function startFakePipedrive() {
  const persons: Person[] = [];
  let nextId = 1;
  const fake = startFakeHttp((req) => {
    if (req.query.get("api_token") !== FAKE_TOKEN) return refuse(401, "unauthorized access");
    const b = req.body ?? {};
    if (req.method === "GET" && req.path === "/api/v1/persons/search") {
      const term = (req.query.get("term") ?? "").toLowerCase();
      if (term.length < 2) return refuse(400, "Search term must be at least 2 characters long");
      const hits = persons.filter((p) => p.emails.includes(term));
      return Response.json({
        success: true,
        data: {
          items: hits.map((p) => ({
            result_score: 1,
            item: { id: p.id, type: "person", name: p.name, emails: p.emails, phones: p.phones, organization: null, owner: { id: p.owner_id }, custom_fields: [] },
          })),
        },
        additional_data: { pagination: { start: 0, limit: 1, more_items_in_collection: false } },
      });
    }
    if (req.method === "POST" && req.path === "/api/v1/persons") {
      if (!b.name) return refuse(400, "Name must be given.");
      const { name, email, phone, org_id, owner_id, ...custom } = b;
      const p: Person = {
        id: nextId++,
        name,
        emails: (email ?? []).map((e: any) => String(e.value).toLowerCase()),
        phones: (phone ?? []).map((e: any) => e.value),
        org_id: org_id ?? null,
        owner_id: owner_id ?? null,
        custom,
      };
      persons.push(p);
      return ok({ id: p.id, name: p.name, add_time: FAKE_ADD_TIME }, 201);
    }
    const put = /^\/api\/v1\/persons\/(\d+)$/.exec(req.path);
    if (req.method === "PUT" && put) {
      const p = persons.find((x) => x.id === Number(put[1]));
      if (!p) return refuse(404, "Person not found");
      const { name, phone, org_id, owner_id, ...custom } = b;
      if (name !== undefined) p.name = name;
      if (phone) p.phones = phone.map((e: any) => e.value);
      if (org_id !== undefined) p.org_id = org_id;
      if (owner_id !== undefined) p.owner_id = owner_id;
      Object.assign(p.custom, custom);
      return ok({ id: p.id, name: p.name, update_time: FAKE_ADD_TIME });
    }
    if (req.method === "POST" && req.path === "/api/v1/deals") {
      if (!b.title) return refuse(400, "Title must be given.");
      if (b.person_id !== undefined && !persons.some((p) => p.id === b.person_id)) return refuse(400, "Person not found.");
      return ok({ id: 100 + nextId++, title: b.title, value: b.value ?? 0, currency: b.currency ?? "USD", pipeline_id: b.pipeline_id ?? 1, stage_id: b.stage_id ?? 1, status: b.status ?? "open", add_time: FAKE_ADD_TIME }, 201);
    }
    return refuse(404, "Unknown method .");
  });
  return { ...fake, persons, seed: (p: Omit<Person, "id" | "custom">) => persons.push({ ...p, id: nextId++, custom: {} }), clear: () => {
      persons.length = 0;
      nextId = 1;
    } };
}

if (import.meta.main) {
  const fake = startFakePipedrive();
  console.log(`fake Pipedrive on ${fake.url}  (apiToken: ${FAKE_TOKEN})`);
}
