// jira/create-issue@1: creates a Jira Cloud issue (POST /rest/api/3/issue).
// The email and API token come only from the step's `jira` connection (Basic email:apiToken). The plain-text
// description becomes Atlassian Document Format: one paragraph per blank-line block, a hard break per line.
// Jira takes no idempotency key, so a step that has started before (ctx.stepStarts > 1) creates nothing and answers
// maybe_created.

type Input = {
  projectKey: string;
  summary: string;
  issueType?: string;
  description?: string;
  labels?: string[];
  priority?: string;
  assigneeAccountId?: string;
  parentKey?: string;
};
type Conn = { site?: string; email?: string; apiToken?: string; apiBase?: string };
type Ctx = { stepStarts?: number | null; connections?: { jira?: Conn } };
type Output = { status: "created" | "maybe_created"; id?: string; key?: string; url?: string };

const TIMEOUT_MS = 15_000;
const NEVER_LEFT = new Set(["ECONNREFUSED", "ConnectionRefused", "ENOTFOUND", "EAI_AGAIN", "FailedToOpenSocket", "ENETUNREACH", "EHOSTUNREACH"]);

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

// Plain text as an ADF document: blocks split on blank lines, lines inside a block joined by hard breaks.
export function toAdf(text: string) {
  const blocks = text.replace(/\r\n?/g, "\n").split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  return {
    type: "doc",
    version: 1,
    content: blocks.map((block) => ({
      type: "paragraph",
      content: block.split("\n").flatMap((line, i) => [...(i ? [{ type: "hardBreak" }] : []), ...(line ? [{ type: "text", text: line }] : [])]),
    })),
  };
}

function baseUrl(conn: Conn): string {
  if (conn.apiBase) return conn.apiBase.replace(/\/+$/, "");
  if (!conn.site || !/^[a-z0-9][a-z0-9-]*$/i.test(conn.site)) throw new Error("the jira connection has no valid site field");
  return `https://${conn.site}.atlassian.net`;
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.jira;
  if (!conn?.email || !conn?.apiToken) throw new Error("the jira connection needs email and apiToken fields");
  const base = baseUrl(conn);
  if (!/^[A-Z][A-Z0-9_]+$/.test(input.projectKey ?? "")) throw fail("invalid_input", "projectKey must be a Jira project key, like ENG");
  if (!input.summary?.trim()) throw fail("invalid_input", "summary is empty");
  if (/[\r\n]/.test(input.summary)) throw fail("invalid_input", "summary must be one line");
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };

  const fields = {
    project: { key: input.projectKey },
    issuetype: { name: input.issueType ?? "Task" },
    summary: input.summary,
    description: input.description?.trim() ? toAdf(input.description) : undefined,
    labels: input.labels,
    priority: input.priority ? { name: input.priority } : undefined,
    assignee: input.assigneeAccountId ? { accountId: input.assigneeAccountId } : undefined,
    parent: input.parentKey ? { key: input.parentKey } : undefined,
  };
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${base}/rest/api/3/issue`, {
      method: "POST",
      headers: {
        authorization: `Basic ${btoa(`${conn.email}:${conn.apiToken}`)}`,
        accept: "application/json",
        "content-type": "application/json",
      },
      body: JSON.stringify({ fields }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `Jira did not answer in ${TIMEOUT_MS / 1000} s; the issue may have been created`);
    const why = NEVER_LEFT.has(e?.code) ? "nothing was sent" : "the issue may have been created";
    throw fail("upstream_unavailable", `Jira could not be reached (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name}); ${why}`);
  }
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {}

  if (res.ok && data?.key) return { status: "created", id: String(data.id), key: String(data.key), url: `${base}/browse/${data.key}` };
  throw jiraError(res, data);
}

// Jira's error answer is {errorMessages: [..], errors: {field: message}}.
function jiraError(res: Response, data: any): Error {
  const parts = [
    ...(Array.isArray(data?.errorMessages) ? data.errorMessages : []),
    ...Object.entries(data?.errors ?? {}).map(([field, m]) => `${field}: ${m}`),
  ];
  const said = parts.join("; ") || `HTTP ${res.status}`;
  const s = res.status;
  if (res.ok) return fail("upstream_unavailable", "Jira answered without an issue key; the issue may have been created");
  if (s === 429) return fail("rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  if (s === 401) return fail("unauthorized", said);
  if (s === 403) return fail("forbidden", said);
  if (s === 404) return fail("not_found", said);
  if (s < 500) return fail("invalid_input", said);
  return fail("upstream_unavailable", `${said}; the issue may have been created`);
}
