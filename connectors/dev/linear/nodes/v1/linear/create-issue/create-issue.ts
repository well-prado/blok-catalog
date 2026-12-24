// linear/create-issue@1: creates an issue in a Linear team (GraphQL mutation issueCreate, POST /graphql).
// The key comes only from the step's `linear` connection: a personal API key (sent as is) or an OAuth access token
// (Bearer). GraphQL errors come back in "errors" (with HTTP 200 or 400) and are read by their extensions.code.
// The node sends no idempotency key, so a step that has started before (ctx.stepStarts > 1) creates nothing and
// answers maybe_created.

type Input = {
  teamId: string;
  title: string;
  description?: string;
  priority?: 0 | 1 | 2 | 3 | 4;
  stateId?: string;
  assigneeId?: string;
  labelIds?: string[];
  projectId?: string;
  parentId?: string;
  dueDate?: string;
};
type Conn = { apiKey?: string; accessToken?: string; apiBase?: string };
type Ctx = { stepStarts?: number | null; connections?: { linear?: Conn } };
type Output = { status: "created" | "maybe_created"; id?: string; identifier?: string; url?: string };

const TIMEOUT_MS = 15_000;
const NEVER_LEFT = new Set(["ECONNREFUSED", "ConnectionRefused", "ENOTFOUND", "EAI_AGAIN", "FailedToOpenSocket", "ENETUNREACH", "EHOSTUNREACH"]);
const MUTATION = `mutation IssueCreate($input: IssueCreateInput!) {
  issueCreate(input: $input) { success issue { id identifier url } }
}`;

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

function validate(input: Input) {
  if (!input.teamId?.trim()) throw fail("invalid_input", "teamId is empty");
  if (!input.title?.trim()) throw fail("invalid_input", "title is empty");
  if (input.priority !== undefined && ![0, 1, 2, 3, 4].includes(input.priority)) throw fail("invalid_input", "priority must be 0 (none) to 4 (low)");
  if (input.dueDate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) throw fail("invalid_input", "dueDate must be YYYY-MM-DD");
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.linear;
  const auth = conn?.accessToken ? `Bearer ${conn.accessToken}` : conn?.apiKey;
  if (!auth) throw new Error("the linear connection needs apiKey or accessToken");
  validate(input);
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };

  const variables = {
    input: {
      teamId: input.teamId,
      title: input.title,
      description: input.description,
      priority: input.priority,
      stateId: input.stateId,
      assigneeId: input.assigneeId,
      labelIds: input.labelIds,
      projectId: input.projectId,
      parentId: input.parentId,
      dueDate: input.dueDate,
    },
  };
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${(conn!.apiBase ?? "https://api.linear.app").replace(/\/+$/, "")}/graphql`, {
      method: "POST",
      headers: { authorization: auth, "content-type": "application/json" },
      body: JSON.stringify({ query: MUTATION, variables }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `Linear did not answer in ${TIMEOUT_MS / 1000} s; the issue may have been created`);
    const why = NEVER_LEFT.has(e?.code) ? "nothing was sent" : "the issue may have been created";
    throw fail("upstream_unavailable", `Linear could not be reached (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name}); ${why}`);
  }
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {}

  if (Array.isArray(data?.errors) && data.errors.length) throw graphqlError(data.errors[0], res);
  const made = data?.data?.issueCreate;
  if (res.ok && made?.success && made.issue?.id) return { status: "created", id: made.issue.id, identifier: made.issue.identifier, url: made.issue.url };
  if (res.ok && made && !made.success) throw fail("provider_rejected", "Linear did not create the issue (success: false)");
  if (res.status === 429) throw fail("rate_limited", `HTTP 429 (retry after ${retryAfter(res)} s)`);
  if (res.status === 401) throw fail("unauthorized", "HTTP 401");
  if (res.status === 403) throw fail("forbidden", "HTTP 403");
  if (res.status >= 400 && res.status < 500) throw fail("invalid_input", `HTTP ${res.status}`);
  throw fail("upstream_unavailable", `HTTP ${res.status}; the issue may have been created`);
}

// One GraphQL error as the contract's code, by Linear's extensions.code (else its type and message).
function graphqlError(err: any, res: Response): Error {
  const ext = err?.extensions ?? {};
  const said = String(ext.userPresentableMessage ?? err?.message ?? "Linear refused the request");
  const code = String(ext.code ?? "").toUpperCase();
  const type = String(ext.type ?? "").toLowerCase();
  if (code === "RATELIMITED" || res.status === 429) return fail("rate_limited", `${said} (retry after ${retryAfter(res)} s)`);
  if (code === "AUTHENTICATION_ERROR" || type === "authentication error") return fail("unauthorized", said);
  if (code === "FORBIDDEN" || type === "forbidden") return fail("forbidden", said);
  if (/not found/i.test(String(err?.message)) || /not found/i.test(said) || code === "ENTITY_NOT_FOUND") return fail("not_found", said);
  if (code === "USAGE_LIMIT_EXCEEDED" || type === "usage limit exceeded") return fail("quota_exceeded", said);
  if (code === "INTERNAL_SERVER_ERROR" || res.status >= 500) return fail("upstream_unavailable", `${said}; the issue may have been created`);
  if (["INPUT_ERROR", "INVALID_INPUT", "BAD_USER_INPUT", "GRAPHQL_VALIDATION_FAILED", "GRAPHQL_PARSE_FAILED"].includes(code) || type === "invalid input")
    return fail("invalid_input", said);
  return fail("provider_rejected", said);
}

// Linear says when its request budget refills (X-RateLimit-Requests-Reset, epoch milliseconds).
function retryAfter(res: Response): string {
  const after = res.headers.get("retry-after");
  if (after) return after;
  const reset = Number(res.headers.get("x-ratelimit-requests-reset"));
  return reset ? String(Math.max(0, Math.ceil((reset - Date.now()) / 1000))) : "?";
}
