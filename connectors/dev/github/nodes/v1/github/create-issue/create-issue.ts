// github/create-issue@1: opens an issue (POST /repos/{owner}/{repo}/issues).
// The token comes only from the step's `github` connection. GitHub takes no idempotency key, so a step that has started
// before (ctx.stepStarts > 1: a crash or timeout after it began) opens nothing and answers maybe_created.

type Input = { owner: string; repo: string; title: string; body?: string; labels?: string[]; assignees?: string[] };
type Ctx = { stepStarts?: number | null; connections?: { github?: Conn } };
type Output = { status: "created" | "maybe_created"; number?: number; id?: number; url?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.github;
  if (!conn?.token) throw new Error("the github connection has no token field");
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const body = { title: input.title, body: input.body, labels: input.labels, assignees: input.assignees };
  const issue = await github(conn, `${repo(input)}/issues`, body, "; the issue may have been created");
  return { status: "created", number: issue.number, id: issue.id, url: issue.html_url };
}

type Conn = { token?: string; apiBase?: string };

const TIMEOUT_MS = 10_000;

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

// A refused request's HTTP status as the catalog's common code (STANDARD.md).
const refusedCode = (status: number) =>
  status === 400 || status === 422 ? "invalid_input"
  : status === 401 ? "unauthorized"
  : status === 403 ? "forbidden"
  : status === 404 ? "not_found"
  : status === 409 || status === 412 ? "conflict"
  : "provider_rejected";
const repo = (i: { owner: string; repo: string }) => `/repos/${encodeURIComponent(i.owner)}/${encodeURIComponent(i.repo)}`;

// One GitHub REST call. A failure becomes a declared code; no message carries the token.
async function github(conn: Conn, path: string, body: unknown, maybe: string): Promise<any> {
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${(conn.apiBase ?? "https://api.github.com").replace(/\/+$/, "")}${path}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${conn.token}`,
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    throw fail("upstream_unavailable", `GitHub did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${maybe}`);
  }
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {}
  if (res.ok) return data;
  const first = data?.errors?.[0];
  const detail = first?.message ?? (first?.field ? `${first.field} ${first.code}` : undefined);
  const said = [data?.message ?? `HTTP ${res.status}`, detail].filter(Boolean).join(": ");
  const h = res.headers;
  // GitHub signals its primary and secondary rate limits with a 403 (or 429) and these headers.
  if (res.status === 429 || (res.status === 403 && (h.has("retry-after") || h.get("x-ratelimit-remaining") === "0"))) {
    const reset = h.get("x-ratelimit-reset");
    const wait = h.get("retry-after") ?? (reset ? Math.max(0, Number(reset) - Math.floor(Date.now() / 1000)) : "?");
    throw fail("rate_limited", `${said} (retry after ${wait} s)`);
  }
  if (res.status === 401) throw fail("unauthorized", said);
  if (res.status === 404) throw fail("not_found", said);
  if (res.status < 500) throw fail(refusedCode(res.status), said);
  throw fail("upstream_unavailable", `${said}${maybe}`);
}
