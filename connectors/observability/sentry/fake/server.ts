// A fake Sentry envelope endpoint on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and DSN: bind them as the sentry connection's apiBase and dsn)
// It reads X-Sentry-Auth's sentry_key and the envelope (a header line, then item header and payload lines), stores
// each event once by event_id, and answers {id} as Sentry does. A wrong key answers 401, another project 403.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_KEY = "fakepublickey";
export const FAKE_PROJECT = "42";
export const FAKE_DSN = `https://${FAKE_KEY}@o1.ingest.sentry.io/${FAKE_PROJECT}`;

export type Envelope = { header: any; items: { header: any; payload: any }[] };

export function parseEnvelope(text: string): Envelope {
  const [head, ...rest] = text.split("\n");
  const items: Envelope["items"] = [];
  for (let i = 0; i + 1 < rest.length; i += 2) items.push({ header: JSON.parse(rest[i]!), payload: JSON.parse(rest[i + 1]!) });
  return { header: JSON.parse(head!), items };
}

export function startFakeSentry() {
  const events = new Map<string, any>();
  const fake = startFakeHttp((req) => {
    const m = /^\/api\/([^/]+)\/envelope\/$/.exec(req.path);
    if (req.method !== "POST" || !m) return Response.json({ detail: "not found" }, { status: 404 });
    const key = /sentry_key=([^,\s]+)/.exec(req.headers.get("x-sentry-auth") ?? "")?.[1];
    if (key !== FAKE_KEY) return Response.json({ detail: "invalid api key" }, { status: 401 });
    if (m[1] !== FAKE_PROJECT) return Response.json({ detail: "event submission rejected with_reason: ProjectId" }, { status: 403 });
    let env: Envelope;
    try {
      env = parseEnvelope(typeof req.body === "string" ? req.body : JSON.stringify(req.body));
    } catch {
      return Response.json({ detail: "invalid envelope" }, { status: 400 });
    }
    const event = env.items.find((i) => i.header.type === "event")?.payload;
    if (!event?.event_id) return Response.json({ detail: "missing event" }, { status: 400 });
    if (!events.has(event.event_id)) events.set(event.event_id, event); // a duplicate event_id is dropped
    return Response.json({ id: event.event_id });
  });
  const reset = fake.reset;
  return Object.assign(fake, {
    events,
    reset: () => {
      reset();
      events.clear();
    },
  });
}

if (import.meta.main) {
  const fake = startFakeSentry();
  console.log(`fake Sentry on ${fake.url}  (dsn: ${FAKE_DSN})`);
}
