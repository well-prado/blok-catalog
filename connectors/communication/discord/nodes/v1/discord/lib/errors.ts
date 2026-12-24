// Discord's answers mapped to the STANDARD.md common codes, for both discord nodes. A refusal is {message, code}
// with a 4xx; a 429 says retry_after (seconds) in its body as well as in its Retry-After header.

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

export const MAYBE = "; the message may have been sent";

export function refusal(status: number, body: any, retryAfterHeader: string | null) {
  const said = typeof body?.message === "string" ? `${body.message} (code ${body.code})` : `HTTP ${status}`;
  if (status === 429) return fail("rate_limited", `${said} (retry after ${body?.retry_after ?? retryAfterHeader ?? "?"} s)`);
  if (status === 401) return fail("unauthorized", said);
  if (status === 403) return fail("forbidden", said);
  if (status === 404) return fail("not_found", said);
  if (status === 409) return fail("conflict", said);
  if (status >= 400 && status < 500) return fail("invalid_input", said);
  return fail("upstream_unavailable", `${said}${MAYBE}`);
}

// A fetch that threw. Never the error's own message: it can carry the URL, and a webhook URL carries its token.
export function unanswered(e: any) {
  if (e?.name === "TimeoutError") return fail("timeout", `Discord did not answer in time${MAYBE}`);
  return fail("upstream_unavailable", `Discord did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${MAYBE}`);
}
