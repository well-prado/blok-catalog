// A fake OneSignal REST API (POST /notifications) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL, app id and API key: bind them as the onesignal connection)
// Answers follow OneSignal's documented shape: 200 {id, external_id, errors?: {invalid_player_ids}}, or
// 200 {id: "", errors: ["All included players are not subscribed"]}; a refused request is {errors: [".."]}.
// An idempotency_key seen before answers the first answer again, with Idempotent-Replayed: true.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_APP_ID = "0b6a4c3e-1f2d-4a5b-8c7d-9e0f1a2b3c4d";
export const FAKE_API_KEY = "os_fake_key";
export const GONE_PREFIX = "gone-"; // a subscription id that unsubscribed: listed in invalid_player_ids

const refuse = (status: number, ...errors: string[]) => Response.json({ errors }, { status });

export function startFakeOneSignal() {
  let nextId = 1;
  const seen = new Map<string, object>();
  const fake = startFakeHttp((req) => {
    if (req.method !== "POST" || req.path !== "/notifications") return refuse(404, "Not Found");
    if (req.headers.get("authorization") !== `Key ${FAKE_API_KEY}`)
      return refuse(401, "Access denied.  Please include an 'Authorization: Key YOUR_APP_API_KEY' header with a valid API key");
    const b = req.body ?? {};
    if (b.app_id !== FAKE_APP_ID) return refuse(400, "app_id not found. You may be missing a Content-Type: application/json header.");
    if (!b.contents?.en) return refuse(400, "Message Notifications must have English language content");
    if (b.include_subscription_ids && b.included_segments)
      return refuse(400, "include_subscription_ids is not compatible with included_segments");
    const key = b.idempotency_key;
    if (key && seen.has(key)) return Response.json(seen.get(key), { headers: { "Idempotent-Replayed": "true" } });
    const ids: string[] = b.include_subscription_ids ?? [];
    const gone = ids.filter((id) => id.startsWith(GONE_PREFIX));
    let answer: object;
    if (ids.length && gone.length === ids.length) answer = { id: "", errors: ["All included players are not subscribed"] };
    else {
      const id = `00000000-0000-4000-8000-${String(nextId++).padStart(12, "0")}`;
      answer = { id, external_id: key ?? null, ...(gone.length ? { errors: { invalid_player_ids: gone } } : {}) };
    }
    if (key) seen.set(key, answer);
    return Response.json(answer);
  });
  return { ...fake, reset: () => (fake.reset(), seen.clear()) };
}

if (import.meta.main) {
  const fake = startFakeOneSignal();
  console.log(`fake OneSignal on ${fake.url}  (appId ${FAKE_APP_ID}, apiKey ${FAKE_API_KEY})`);
}
