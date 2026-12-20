// A fake GA4 Measurement Protocol on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL, measurement id and api secret: bind them as the ga4 connection's)
// /mp/collect answers 204 to anything, as the real one does (it never reports a malformed event or a wrong secret);
// /debug/mp/collect records nothing and answers {validationMessages: [{fieldPath, description, validationCode}]}.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_MEASUREMENT = "G-FAKE123";
export const FAKE_SECRET = "fake-ga4-api-secret";
export const SLOW_MEASUREMENT = "G-SLOW"; // answers after 1 s: a test sets a short timeoutMs

type Msg = { fieldPath: string; description: string; validationCode: string };
const NAME = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;

export function validate(body: any): Msg[] {
  const out: Msg[] = [];
  if (!body?.client_id) out.push({ fieldPath: "client_id", description: "client_id is required.", validationCode: "VALUE_REQUIRED" });
  const events = Array.isArray(body?.events) ? body.events : [];
  if (!events.length) out.push({ fieldPath: "events", description: "events is required.", validationCode: "VALUE_REQUIRED" });
  for (const e of events) {
    if (!NAME.test(e?.name ?? "")) out.push({ fieldPath: "events.name", description: `Event name ${e?.name} is invalid.`, validationCode: "NAME_INVALID" });
    if (e?.params?.value !== undefined && !e?.params?.currency)
      out.push({ fieldPath: "events.params.currency", description: "currency is required when value is set.", validationCode: "VALUE_REQUIRED" });
  }
  return out;
}

export function startFakeGa4() {
  return startFakeHttp(async (req) => {
    if (req.method !== "POST") return new Response(null, { status: 405 });
    if (req.query.get("measurement_id") === SLOW_MEASUREMENT) await Bun.sleep(1000);
    if (req.path === "/mp/collect") return new Response(null, { status: 204 });
    if (req.path === "/debug/mp/collect") return Response.json({ validationMessages: validate(req.body) });
    return new Response("Not Found", { status: 404 });
  });
}

if (import.meta.main) {
  const fake = startFakeGa4();
  console.log(`fake GA4 Measurement Protocol on ${fake.url}  (measurementId: ${FAKE_MEASUREMENT}, apiSecret: ${FAKE_SECRET})`);
}
