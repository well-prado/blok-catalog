// Slack's answers mapped to the STANDARD.md common codes, for the slack nodes. The Web API answers most
// refusals with HTTP 200 and {ok: false, error: "<word>"}; an incoming webhook answers the word as text with a 4xx.

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

const UNAUTHORIZED = new Set([
  "not_authed", "invalid_auth", "account_inactive", "token_revoked", "token_expired", "invalid_token", "no_service",
]);
const FORBIDDEN = new Set([
  "missing_scope", "not_allowed_token_type", "not_in_channel", "restricted_action", "restricted_action_read_only_channel",
  "restricted_action_thread_only_channel", "restricted_action_non_threadable_channel", "ekm_access_denied",
  "team_access_not_granted", "action_prohibited", "cant_update_message", "cant_delete_message", "posting_to_general_channel_denied",
]);
const NOT_FOUND = new Set(["channel_not_found", "message_not_found", "user_not_found", "thread_not_found", "no_such_channel", "users_not_found", "file_not_found"]);
const INVALID = new Set([
  "no_text", "msg_too_long", "invalid_blocks", "invalid_blocks_format", "too_many_attachments", "invalid_arguments",
  "invalid_payload", "invalid_json", "json_not_object", "invalid_attachments", "too_many_blocks", "invalid_name", "invalid_name_specials", "invalid_name_maxlength", "invalid_cursor", "cant_invite_self", "invalid_metadata_format",
]);
const CONFLICT = new Set(["is_archived", "channel_is_archived", "edit_window_closed", "already_reacted", "name_taken"]);
// Slack's own words for a failure on its side.
const TRANSIENT = new Set(["internal_error", "fatal_error", "service_unavailable", "request_timeout"]);

// `maybe` ends the message of a failure after which the post may still have happened.
export function refusal(status: number, said: string, retryAfter: string | null, maybe = "") {
  if (status === 429 || said === "ratelimited" || said === "rate_limited") return fail("rate_limited", `${said} (retry after ${retryAfter ?? "?"} s)`);
  if (status >= 500 || TRANSIENT.has(said)) return fail("upstream_unavailable", `${said}${maybe}`);
  if (UNAUTHORIZED.has(said) || status === 401) return fail("unauthorized", said);
  if (FORBIDDEN.has(said) || status === 403) return fail("forbidden", said);
  if (NOT_FOUND.has(said) || status === 404) return fail("not_found", said);
  if (CONFLICT.has(said) || status === 409 || status === 410) return fail("conflict", said);
  if (INVALID.has(said) || status === 400 || status === 422) return fail("invalid_input", said);
  return fail("provider_rejected", said);
}

// A fetch that threw: no answer in time is `timeout` (the post may have happened), anything else is
// `upstream_unavailable`. Never the error's own message: it can carry the URL.
export function unanswered(e: any, maybe = "") {
  if (e?.name === "TimeoutError") return fail("timeout", `Slack did not answer in time${maybe}`);
  return fail("upstream_unavailable", `Slack did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${maybe}`);
}
