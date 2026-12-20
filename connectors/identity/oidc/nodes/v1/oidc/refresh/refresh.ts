// oidc/refresh@1: new tokens for a refresh_token (grant_type=refresh_token). An id_token in the answer is checked like
// exchange-code's (no nonce). A provider that does not rotate refresh tokens (Google) answers none: the node then
// answers the one it was given, so the caller can always store tokens.refreshToken.
import { checkIdToken, endpointsOf, fail, providerOf, tokenRequest, tokensOf, type Ctx, type Tokens } from "../lib/provider";

type Input = { refreshToken: string; scopes?: string[] };
type Output = { tokens: Tokens; subject?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const p = providerOf(ctx);
  if (!input.refreshToken) throw fail("invalid_input", "refreshToken must not be empty");
  const ends = await endpointsOf(p, ["token_endpoint", "jwks_uri"]);
  const json = await tokenRequest(p, ends.token_endpoint!, {
    grant_type: "refresh_token",
    refresh_token: input.refreshToken,
    scope: input.scopes?.length ? input.scopes.join(" ") : undefined,
  });
  const out: Output = { tokens: tokensOf(json, input.refreshToken) };
  if (typeof json.id_token === "string") out.subject = (await checkIdToken(p, ends, json.id_token)).sub;
  return out;
}
