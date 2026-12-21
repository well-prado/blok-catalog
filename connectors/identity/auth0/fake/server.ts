// A fake Auth0 tenant (the client-credentials token endpoint and Management API v2 users) on the shared fake-http kit.
// Run alone: bun fake/server.ts   (prints its URL and the client credentials)
// Answers follow Auth0's documented shapes: POST /oauth/token {grant_type: "client_credentials", client_id,
// client_secret, audience} → {access_token, expires_in, token_type: "Bearer"} or 401 {error: "access_denied",
// error_description}; GET/PATCH /api/v2/users/{id} with `Authorization: Bearer <token>` → a user, or {statusCode, error,
// message, errorCode}. PATCH merges user_metadata and app_metadata at the top level and removes keys set to null.
import { startFakeHttp } from "../../../../kit/fake-http";

export const DOMAIN = "fake-tenant.us.auth0.com";
export const CLIENT_ID = "fake-client-id";
export const CLIENT_SECRET = "fake-client-secret";

const apiErr = (statusCode: number, error: string, message: string, errorCode: string) =>
  Response.json({ statusCode, error, message, errorCode }, { status: statusCode });

export const JANE = {
  user_id: "auth0|jane",
  email: "jane@example.com",
  email_verified: true,
  name: "Jane Doe",
  given_name: "Jane",
  family_name: "Doe",
  nickname: "jane",
  picture: "https://s.gravatar.com/avatar/jane.png",
  created_at: "2026-01-02T03:04:05.000Z",
  updated_at: "2026-12-01T00:00:00.000Z",
  last_login: "2026-12-20T10:00:00.000Z",
  logins_count: 7,
  identities: [{ provider: "auth0", connection: "Username-Password-Authentication", user_id: "jane", isSocial: false }],
  user_metadata: { theme: "dark", address: { city: "Recife" } },
  app_metadata: { plan: "pro" },
};

export function startFakeAuth0(tokenLife = 86400) {
  const users = new Map<string, any>();
  const issued = new Set<string>();
  let n = 0;
  const load = () => {
    users.clear();
    users.set(JANE.user_id, structuredClone(JANE));
  };
  load();

  const fake = startFakeHttp((req) => {
    if (req.method === "POST" && req.path === "/oauth/token") {
      const b = req.body ?? {};
      if (b.grant_type !== "client_credentials") return Response.json({ error: "unsupported_grant_type", error_description: "Unsupported grant type" }, { status: 400 });
      if (b.client_id !== CLIENT_ID || b.client_secret !== CLIENT_SECRET)
        return Response.json({ error: "access_denied", error_description: "Unauthorized" }, { status: 401 });
      if (b.audience !== `https://${DOMAIN}/api/v2/`)
        return Response.json({ error: "access_denied", error_description: `Service not found: ${b.audience}` }, { status: 403 });
      const token = `mgmt-token-${++n}`;
      issued.add(token);
      return Response.json({ access_token: token, expires_in: tokenLife, token_type: "Bearer", scope: "read:users update:users" });
    }
    const m = /^\/api\/v2\/users\/([^/]+)$/.exec(req.path);
    if (!m) return apiErr(404, "Not Found", "Not Found", "not_found");
    const auth = req.headers.get("authorization") ?? "";
    if (!issued.has(auth.replace(/^Bearer /, ""))) return apiErr(401, "Unauthorized", "Invalid token", "invalid_token");
    const user = users.get(decodeURIComponent(m[1]!));
    if (!user) return apiErr(404, "Not Found", "The user does not exist.", "inexistent_user");
    if (req.method === "GET") return Response.json(user);
    if (req.method === "PATCH") {
      for (const [field, value] of Object.entries(req.body ?? {})) {
        if (field !== "user_metadata" && field !== "app_metadata") return apiErr(400, "Bad Request", `Payload validation error: unknown property ${field}`, "invalid_body");
        const merged = { ...user[field] };
        for (const [k, v] of Object.entries(value as object)) {
          if (v === null) delete merged[k];
          else merged[k] = v;
        }
        user[field] = merged;
      }
      return Response.json(user);
    }
    return apiErr(405, "Method Not Allowed", "Method Not Allowed", "method_not_allowed");
  });
  return { ...fake, users, load, revokeAll: () => issued.clear(), tokensIssued: () => n };
}

if (import.meta.main) {
  const fake = startFakeAuth0();
  console.log(`fake Auth0 on ${fake.url}  (domain ${DOMAIN}, clientId ${CLIENT_ID}, clientSecret ${CLIENT_SECRET})`);
}
