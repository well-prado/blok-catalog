// A fake PostHog (capture /i/v0/e/ and flags /flags?v=2) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and key: bind them as the posthog connection's apiBase and apiKey)
// Capture keeps one event per uuid, as PostHog deduplicates. Flags: new-checkout is on for everyone, pricing-test is
// multivariate (variant "b", payload {"price":9}), beta is on only for personProperties.plan "pro", and off-flag is
// off; any other key is not in the project.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_KEY = "phc_fakeprojectkey";

const unauthorized = () =>
  Response.json(
    { type: "authentication_error", code: "invalid_api_key", detail: "Project API key invalid. You can find your project API key in PostHog project settings." },
    { status: 401 },
  );
const invalid = (detail: string) => Response.json({ type: "validation_error", code: "invalid_payload", detail }, { status: 400 });

type Flag = { key: string; enabled: boolean; variant: string | null; reason: { code: string }; metadata: { id: number; version: number; payload: string | null } };
const flag = (key: string, enabled: boolean, variant: string | null = null, payload: string | null = null): Flag => ({
  key,
  enabled,
  variant,
  reason: { code: enabled ? "condition_match" : "no_condition_match" },
  metadata: { id: 1, version: 1, payload },
});

function evaluate(key: string, body: any): Flag | null {
  switch (key) {
    case "new-checkout":
      return flag(key, true);
    case "pricing-test":
      return flag(key, true, "b", '{"price":9}');
    case "beta":
      return flag(key, body.person_properties?.plan === "pro");
    case "off-flag":
      return flag(key, false);
    default:
      return null;
  }
}

export function startFakePosthog() {
  const events = new Map<string, any>();
  const fake = startFakeHttp((req) => {
    if (req.method !== "POST") return new Response("not found", { status: 404 });
    const body = req.body && typeof req.body === "object" ? req.body : null;
    if (!body) return invalid("Malformed request data");
    if (body.api_key !== FAKE_KEY) return unauthorized();
    if (req.path === "/i/v0/e/") {
      if (!body.event) return invalid("Invalid payload: missing event");
      if (!body.distinct_id) return invalid("Invalid payload: missing distinct_id");
      if (!events.has(body.uuid)) events.set(body.uuid, body);
      return Response.json({ status: "Ok" });
    }
    if (req.path === "/flags") {
      const flags: Record<string, Flag> = {};
      for (const key of body.flag_keys_to_evaluate ?? []) {
        const f = evaluate(key, body);
        if (f) flags[key] = f;
      }
      return Response.json({ flags, errorsWhileComputingFlags: false, requestId: "req_1" });
    }
    return new Response("not found", { status: 404 });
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
  const fake = startFakePosthog();
  console.log(`fake PostHog on ${fake.url}  (apiKey: ${FAKE_KEY})`);
}
