// A fake RD Station Marketing API (conversions event and contact upsert by e-mail) on the shared fake-http kit, for
// this connector's tests. Run alone: bun fake/server.ts   (prints its URL, API key and access token)
// Answers follow RD's documented shapes: {event_uuid}; a contact object; {errors: {error_type, error_message}}, or a
// map of field to a list of them.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_API_KEY = "fake-rd-public-key";
export const FAKE_ACCESS_TOKEN = "fake-rd-access-token";
export const KNOWN_FIELDS = ["cf_plan", "cf_source"];

const refuse = (status: number, errors: unknown) => Response.json({ errors }, { status });

export function startFakeRdStation() {
  const contacts = new Map<string, any>();
  let n = 0;
  const fake = startFakeHttp((req) => {
    const b = req.body ?? {};
    if (req.method === "POST" && req.path === "/platform/conversions") {
      if (req.query.get("api_key") !== FAKE_API_KEY) return refuse(401, { error_type: "UNAUTHORIZED", error_message: "Invalid token." });
      if (b.event_type !== "CONVERSION" || !b.payload?.email || !b.payload?.conversion_identifier)
        return refuse(400, [{ error_type: "INVALID_FIELDS", error_message: "payload.email and payload.conversion_identifier are required" }]);
      n++;
      return Response.json({ event_uuid: `5408c5a3-4711-4f2e-8d0b-${String(n).padStart(12, "0")}` });
    }
    const m = /^\/platform\/contacts\/email:(.+)$/.exec(req.path);
    if (req.method === "PATCH" && m) {
      if (req.headers.get("authorization") !== `Bearer ${FAKE_ACCESS_TOKEN}`)
        return refuse(401, { error_type: "UNAUTHORIZED", error_message: "Invalid token." });
      const unknown = Object.keys(b).filter((k) => k.startsWith("cf_") && !KNOWN_FIELDS.includes(k));
      if (unknown.length) return refuse(400, Object.fromEntries(unknown.map((k) => [k, [{ error_type: "INVALID_FIELD", error_message: "Field does not exist" }]])));
      const email = decodeURIComponent(m[1]!);
      const c = contacts.get(email) ?? { uuid: `c2f3d2b4-0000-4000-8000-${String(++n).padStart(12, "0")}`, email, name: null, tags: [] };
      Object.assign(c, b, { tags: b.tags ? b.tags.map((t: string) => t.toLowerCase()) : c.tags });
      contacts.set(email, c);
      return Response.json(c);
    }
    return refuse(404, { error_type: "RESOURCE_NOT_FOUND", error_message: "Not found" });
  });
  return { ...fake, contacts, clear: () => { contacts.clear(); n = 0; } };
}

if (import.meta.main) {
  const fake = startFakeRdStation();
  console.log(`fake RD Station on ${fake.url}  (apiKey: ${FAKE_API_KEY}, accessToken: ${FAKE_ACCESS_TOKEN})`);
}
