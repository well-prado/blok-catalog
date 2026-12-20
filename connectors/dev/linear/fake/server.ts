// A fake Linear GraphQL API (the issueCreate mutation) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and key: bind them as the linear connection's apiBase and apiKey)
// Answers follow Linear's shapes: {data: {issueCreate: {success, issue}}}, and GraphQL errors
// {errors: [{message, extensions: {type, code, userPresentableMessage}}]} with HTTP 400, as Linear sends them.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_KEY = "lin_api_fake_personal_key";
export const FAKE_OAUTH = "fake-linear-oauth-token";
export const TEAM = "9cfb482a-81e3-4154-b5b9-2c805e70a02d";

export const gqlError = (message: string, code: string, type: string, status = 400) =>
  Response.json({ errors: [{ message, extensions: { type, code, userError: true, userPresentableMessage: message } }] }, { status });

export function startFakeLinear() {
  let n = 123;
  return startFakeHttp((req) => {
    if (req.method !== "POST" || req.path !== "/graphql") return new Response("Not Found", { status: 404 });
    const auth = req.headers.get("authorization");
    if (auth !== FAKE_KEY && auth !== `Bearer ${FAKE_OAUTH}`)
      return gqlError("Authentication required, not authenticated", "AUTHENTICATION_ERROR", "authentication error");
    const { query, variables } = req.body ?? {};
    if (typeof query !== "string" || !query.includes("issueCreate")) return gqlError("Cannot query field", "GRAPHQL_VALIDATION_FAILED", "graphql error");
    const input = variables?.input ?? {};
    if (input.teamId !== TEAM) return gqlError("Entity not found: Team", "INPUT_ERROR", "invalid input");
    if (!input.title) return gqlError("Argument Validation Error", "INPUT_ERROR", "invalid input");
    const id = `a1b2c3d4-0000-4000-8000-${String(n).padStart(12, "0")}`;
    const identifier = `ENG-${n++}`;
    return Response.json({
      data: { issueCreate: { success: true, issue: { id, identifier, url: `https://linear.app/acme/issue/${identifier.toLowerCase()}` } } },
    });
  });
}

if (import.meta.main) {
  const fake = startFakeLinear();
  console.log(`fake Linear on ${fake.url}  (apiKey: ${FAKE_KEY}, team: ${TEAM})`);
}
