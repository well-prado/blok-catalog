// A fake LaunchDarkly server-side SDK polling endpoint on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and SDK key: bind them as the launchdarkly connection's apiBase and
// sdkKey)
// Answers follow LaunchDarkly's documented shape: GET /sdk/latest-all with `Authorization: <sdk key>` → {flags: {key:
// flag}, segments: {}}; a wrong key → 401.
import { startFakeHttp } from "../../../../kit/fake-http";

export const SDK_KEY = "sdk-fake-0000";

const flag = (key: string, extra: Record<string, unknown>) => ({
  key,
  version: 1,
  on: true,
  salt: "salt",
  prerequisites: [],
  targets: [],
  contextTargets: [],
  rules: [],
  fallthrough: { variation: 0 },
  offVariation: 1,
  variations: [true, false],
  clientSide: false,
  deleted: false,
  ...extra,
});

export const FLAGS: Record<string, any> = {
  "new-checkout": flag("new-checkout", {
    variations: [false, true],
    offVariation: 0,
    fallthrough: { variation: 0 },
    targets: [{ values: ["vip-1", "vip-2"], variation: 1 }],
    contextTargets: [
      { contextKind: "user", values: [], variation: 1 },
      { contextKind: "organization", values: ["org-acme"], variation: 1 },
    ],
    rules: [
      { id: "rule-br", clauses: [{ contextKind: "user", attribute: "country", op: "in", values: ["BR", "PT"], negate: false }], variation: 1, trackEvents: false },
      { id: "rule-not-staff", clauses: [{ attribute: "email", op: "in", values: ["staff@example.com"], negate: true }, { attribute: "plan", op: "in", values: ["beta"] }], variation: 1 },
    ],
  }),
  "kill-switch": flag("kill-switch", { on: false, offVariation: 1 }),
  "no-off-variation": flag("no-off-variation", { on: false, offVariation: undefined }),
  "needs-checkout": flag("needs-checkout", { variations: ["new", "old"], fallthrough: { variation: 0 }, offVariation: 1, prerequisites: [{ key: "new-checkout", variation: 1 }] }),
  "rollout": flag("rollout", { fallthrough: { rollout: { variations: [{ variation: 0, weight: 50000 }, { variation: 1, weight: 50000 }] } } }),
  "regex-rule": flag("regex-rule", { rules: [{ id: "r1", clauses: [{ attribute: "email", op: "endsWith", values: ["@acme.com"] }], variation: 1 }] }),
  "broken": flag("broken", { fallthrough: { variation: 7 } }),
  "gone": flag("gone", { deleted: true }),
};

export function startFakeLaunchdarkly() {
  return startFakeHttp((req) => {
    if (req.headers.get("authorization") !== SDK_KEY) return new Response(null, { status: 401 });
    if (req.method === "GET" && req.path === "/sdk/latest-all") return Response.json({ flags: FLAGS, segments: {} });
    return new Response(null, { status: 404 });
  });
}

if (import.meta.main) {
  const fake = startFakeLaunchdarkly();
  console.log(`fake LaunchDarkly on ${fake.url}  (sdkKey ${SDK_KEY})`);
}
