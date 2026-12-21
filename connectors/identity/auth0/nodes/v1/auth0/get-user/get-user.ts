// auth0/get-user@1: reads one user from Auth0's Management API (GET /api/v2/users/{id}): profile, identities, blocked,
// login stats, user_metadata and app_metadata.
import { auth0, userPath, type Ctx } from "../lib/client.ts";

const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);

export default async function execute(input: { userId: string }, ctx: Ctx) {
  const call = auth0(ctx);
  const u = await call("GET", userPath(input.userId));
  const out: Record<string, unknown> = {
    userId: String(u.user_id),
    blocked: Boolean(u.blocked),
    identities: (u.identities ?? []).map((i: any) => ({
      provider: String(i.provider ?? ""),
      connection: String(i.connection ?? ""),
      userId: String(i.user_id ?? ""),
      isSocial: Boolean(i.isSocial),
    })),
    userMetadata: u.user_metadata ?? {},
    appMetadata: u.app_metadata ?? {},
  };
  const opt: [string, unknown][] = [
    ["email", str(u.email)],
    ["emailVerified", typeof u.email_verified === "boolean" ? u.email_verified : undefined],
    ["phoneNumber", str(u.phone_number)],
    ["phoneVerified", typeof u.phone_verified === "boolean" ? u.phone_verified : undefined],
    ["name", str(u.name)],
    ["givenName", str(u.given_name)],
    ["familyName", str(u.family_name)],
    ["nickname", str(u.nickname)],
    ["picture", str(u.picture)],
    ["createdAt", str(u.created_at)],
    ["updatedAt", str(u.updated_at)],
    ["lastLogin", str(u.last_login)],
    ["loginsCount", typeof u.logins_count === "number" ? u.logins_count : undefined],
  ];
  for (const [k, v] of opt) if (v !== undefined) out[k] = v;
  return out;
}
