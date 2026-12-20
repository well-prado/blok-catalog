// github-oauth/authorize-url@1: the URL that sends a user to sign in with GitHub (an OAuth App or a GitHub App's user
// authorization), with PKCE S256 and the caller's state. No request: the URL is made here.
import { connOf, fail, isUrl, pkce, VERIFIER, type Ctx } from "../lib/github";

type Input = {
  redirectUri: string;
  state: string;
  codeVerifier?: string;
  scopes?: string[];
  login?: string;
  allowSignup?: boolean;
  prompt?: "select_account";
};
type Output = { url: string; codeVerifier: string; codeChallenge: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const c = connOf(ctx, false);
  if (!isUrl(input.redirectUri)) throw fail("invalid_input", "redirectUri must be an absolute URL");
  if (!input.state) throw fail("invalid_input", "state must not be empty");
  if (input.codeVerifier !== undefined && !VERIFIER.test(input.codeVerifier))
    throw fail("invalid_input", "codeVerifier must be 43 to 128 characters of A-Z a-z 0-9 - . _ ~ (RFC 7636)");
  const { codeVerifier, codeChallenge } = pkce(input.codeVerifier);
  const url = new URL(`${c.webBase}/login/oauth/authorize`);
  const params: Record<string, string | undefined> = {
    client_id: c.clientId,
    redirect_uri: input.redirectUri,
    scope: (input.scopes ?? ["read:user", "user:email"]).join(" "),
    state: input.state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    login: input.login,
    allow_signup: input.allowSignup === undefined ? undefined : String(input.allowSignup),
    prompt: input.prompt,
  };
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") url.searchParams.set(k, v);
  return { url: url.toString(), codeVerifier, codeChallenge };
}
