// A fake GitHub for the OAuth web flow, on the shared fake-http kit: login/oauth/access_token (with PKCE), /user and
// /user/emails, for this connector's tests. webBase and apiBase both point at it.
// Like GitHub, a refused code answers HTTP 200 with an `error` field.
// Run alone: bun fake/server.ts
import { createHash, randomBytes } from "node:crypto";
import { startFakeHttp } from "../../../../kit/fake-http";

export const CLIENT_ID = "Iv1.fakeclient";
export const CLIENT_SECRET = "fake-github-secret";

export type FakeUser = { id: number; login: string; name: string | null; email: string | null; avatar_url: string };
type Grant = { redirectUri: string; challenge?: string; scope: string; emails?: unknown[] | number; user?: Partial<FakeUser>; used?: boolean; expiring?: boolean };

export const OCTOCAT: FakeUser = { id: 583231, login: "octocat", name: "The Octocat", email: "octo@public.example.com", avatar_url: "https://avatars.githubusercontent.com/u/583231" };
export const EMAILS = [
  { email: "old@example.com", primary: false, verified: true, visibility: null },
  { email: "octo@example.com", primary: true, verified: true, visibility: "public" },
];

export function startFakeGitHub() {
  const grants = new Map<string, Grant>();
  const tokens = new Map<string, Grant>();
  const error = (error: string, error_description: string) => Response.json({ error, error_description, error_uri: "https://docs.github.com" });

  const fake = startFakeHttp((req) => {
    if (req.method === "POST" && req.path === "/login/oauth/access_token") {
      const f = new URLSearchParams(String(req.body ?? ""));
      if (f.get("client_id") !== CLIENT_ID || f.get("client_secret") !== CLIENT_SECRET)
        return error("incorrect_client_credentials", "The client_id and/or client_secret passed are incorrect.");
      const g = grants.get(f.get("code") ?? "");
      if (!g || g.used) return error("bad_verification_code", "The code passed is incorrect or expired.");
      if (g.redirectUri !== f.get("redirect_uri")) return error("redirect_uri_mismatch", "The redirect_uri MUST match the registered callback URL for this application.");
      const v = f.get("code_verifier");
      if (g.challenge && (!v || createHash("sha256").update(v).digest("base64url") !== g.challenge))
        return error("bad_verification_code", "The code_verifier does not match the code_challenge.");
      g.used = true;
      const token = `gho_fake${randomBytes(4).toString("hex")}`;
      tokens.set(token, g);
      return Response.json({
        access_token: token,
        token_type: "bearer",
        scope: g.scope,
        ...(g.expiring ? { expires_in: 28800, refresh_token: `ghr_fake${randomBytes(4).toString("hex")}`, refresh_token_expires_in: 15897600 } : {}),
      });
    }
    const g = tokens.get((req.headers.get("authorization") ?? "").replace(/^Bearer /, ""));
    if (req.method === "GET" && (req.path === "/user" || req.path === "/user/emails")) {
      if (!g) return Response.json({ message: "Bad credentials" }, { status: 401 });
      if (req.path === "/user") return Response.json({ ...OCTOCAT, ...g.user });
      if (typeof g.emails === "number") return Response.json({ message: "Resource not accessible by integration" }, { status: g.emails });
      return Response.json(g.emails ?? EMAILS);
    }
    return Response.json({ message: "Not Found" }, { status: 404 });
  });

  return {
    ...fake,
    // A code GitHub will take once. emails: the /user/emails list, or a status it answers (403 without user:email).
    grant: (g: Omit<Grant, "scope" | "challenge"> & { scope?: string; codeVerifier?: string }) => {
      const code = randomBytes(10).toString("hex");
      const challenge = g.codeVerifier ? createHash("sha256").update(g.codeVerifier).digest("base64url") : undefined;
      grants.set(code, { scope: "read:user,user:email", ...g, challenge });
      return code;
    },
  };
}

if (import.meta.main) {
  const fake = startFakeGitHub();
  console.log(`fake GitHub on ${fake.url}  (clientId ${CLIENT_ID}, clientSecret ${CLIENT_SECRET}; set webBase and apiBase to it)`);
}
