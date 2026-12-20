// oidc/exchange-code@1: trades the code from the sign-in redirect for tokens at the token endpoint, checks the id_token
// (signature by the issuer's JWKS, iss, aud, exp, nonce) and answers the normalized profile.
// The JWKS is loaded before the code is sent, so an outage there leaves the code unused.
import { checkIdToken, endpointsOf, fail, isUrl, loadJwks, providerOf, tokenRequest, tokensOf, type Ctx, type Tokens } from "../lib/provider";

type Input = { code: string; redirectUri: string; codeVerifier?: string; nonce?: string };
type Output = {
  subject: string;
  issuer: string;
  email?: string;
  emailVerified: boolean;
  name?: string;
  picture?: string;
  tokens: Tokens;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const p = providerOf(ctx);
  if (!input.code) throw fail("invalid_input", "code must not be empty");
  if (!isUrl(input.redirectUri)) throw fail("invalid_input", "redirectUri must be an absolute URL");
  const ends = await endpointsOf(p, ["token_endpoint", "jwks_uri"]);
  await loadJwks(ends.jwks_uri!);
  const json = await tokenRequest(p, ends.token_endpoint!, {
    grant_type: "authorization_code",
    code: input.code,
    redirect_uri: input.redirectUri,
    code_verifier: input.codeVerifier,
  });
  if (typeof json.id_token !== "string") throw fail("provider_rejected", "the token endpoint answered no id_token: ask for the openid scope");
  const c = await checkIdToken(p, ends, json.id_token, input.nonce);

  const out: Output = { subject: c.sub, issuer: c.iss, emailVerified: false, tokens: tokensOf(json) };
  if (typeof c.email === "string" && c.email) {
    out.email = c.email;
    out.emailVerified = c.email_verified === true || c.email_verified === "true"; // Apple sends "true"
  }
  if (typeof c.name === "string" && c.name) out.name = c.name;
  if (typeof c.picture === "string" && c.picture) out.picture = c.picture;
  return out;
}
