// oidc/authorize-url@1: the URL that sends a user to the provider's sign-in, with PKCE S256 and the caller's state.
// The authorization endpoint comes from the connection (authorizationEndpoint) or the issuer's discovery document.
// With no codeVerifier in the input it makes one: keep the answered codeVerifier (in the session) for exchange-code.
import { pkce, VERIFIER } from "../lib/jose";
import { APPLE, endpointsOf, fail, isUrl, providerOf, type Ctx } from "../lib/provider";

type Input = {
  redirectUri: string;
  state: string;
  codeVerifier?: string;
  scopes?: string[];
  nonce?: string;
  prompt?: string;
  loginHint?: string;
  responseMode?: "query" | "fragment" | "form_post";
  extraParams?: Record<string, string>;
};
type Output = { url: string; codeVerifier: string; codeChallenge: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const p = providerOf(ctx);
  if (!isUrl(input.redirectUri)) throw fail("invalid_input", "redirectUri must be an absolute URL");
  if (!input.state) throw fail("invalid_input", "state must not be empty");
  if (input.codeVerifier !== undefined && !VERIFIER.test(input.codeVerifier))
    throw fail("invalid_input", "codeVerifier must be 43 to 128 characters of A-Z a-z 0-9 - . _ ~ (RFC 7636)");
  const apple = p.issuer.replace(/\/+$/, "") === APPLE;
  const asked = input.scopes?.length ? input.scopes : apple ? ["openid", "email", "name"] : ["openid", "email", "profile"];
  const scopes = asked.includes("openid") ? asked : ["openid", ...asked];
  // Apple sends name and email only to a form_post redirect.
  const responseMode = input.responseMode ?? (apple && scopes.some((s) => s !== "openid") ? "form_post" : undefined);

  const { codeVerifier, codeChallenge } = pkce(input.codeVerifier);
  const ends = await endpointsOf(p, ["authorization_endpoint"]);
  const url = new URL(ends.authorization_endpoint!);
  const params: Record<string, string | undefined> = {
    ...input.extraParams,
    response_type: "code",
    client_id: p.clientId,
    redirect_uri: input.redirectUri,
    scope: scopes.join(" "),
    state: input.state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    nonce: input.nonce,
    prompt: input.prompt,
    login_hint: input.loginHint,
    response_mode: responseMode,
  };
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") url.searchParams.set(k, v);
  return { url: url.toString(), codeVerifier, codeChallenge };
}
