// A fake Mailgun POST /v3/<domain>/messages on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL, key and domain: bind them as the mailgun connection's fields)
// Answers follow Mailgun's shape: 200 {id: "<...@domain>", message: "Queued. Thank you."}, errors {message}, and a
// plain-text "Forbidden" for a wrong key.
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

export const FAKE_KEY = "fake-mailgun-api-key";
export const FAKE_DOMAIN = "mg.example.com";

const refuse = (status: number, message: string) => Response.json({ message }, { status });

// The multipart body, parsed again from the raw text the kit kept.
export async function formOf(req: Recorded): Promise<FormData> {
  return new Response(String(req.body ?? ""), { headers: { "content-type": req.headers.get("content-type") ?? "" } }).formData();
}

export function startFakeMailgun() {
  let next = 1;
  return startFakeHttp(async (req) => {
    const m = /^\/v3\/([^/]+)\/messages$/.exec(req.path);
    if (req.method !== "POST" || !m) return refuse(404, "Not Found");
    if (req.headers.get("authorization") !== `Basic ${Buffer.from(`api:${FAKE_KEY}`).toString("base64")}`)
      return new Response("Forbidden", { status: 401 });
    if (decodeURIComponent(m[1]!) !== FAKE_DOMAIN) return refuse(404, `Domain not found: ${decodeURIComponent(m[1]!)}`);
    const f = await formOf(req);
    if (!f.get("from")) return refuse(400, "from parameter is missing");
    if (!f.getAll("to").length) return refuse(400, "to parameter is missing");
    if (!f.get("text") && !f.get("html")) return refuse(400, "Need at least one of 'text', 'html', 'amp-html' or 'template' parameters specified");
    return Response.json({ id: `<20261220100000.${String(next++).padStart(4, "0")}@${FAKE_DOMAIN}>`, message: "Queued. Thank you." });
  });
}

if (import.meta.main) {
  const fake = startFakeMailgun();
  console.log(`fake Mailgun on ${fake.url}  (apiKey: ${FAKE_KEY}, domain: ${FAKE_DOMAIN})`);
}
