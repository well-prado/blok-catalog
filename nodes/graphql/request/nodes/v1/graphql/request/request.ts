// graphql/request@1: one GraphQL query or mutation over HTTP. The address and the token come only from the step's
// `graphql` connection. GraphQL has no idempotency key, so a mutation is sent only by a step that never started before.
type Input = { query: string; variables?: Record<string, unknown>; operationName?: string };
type Conn = { url?: string; token?: string; header?: string };
type Ctx = { stepStarts?: number | null; connections?: { graphql?: Conn } };
type Output = { status: "done" | "maybe_done"; data?: unknown };

const TIMEOUT_MS = 30_000;
const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

const refusedCode = (status: number) =>
  status === 400 || status === 422 ? "invalid_input"
  : status === 401 ? "unauthorized"
  : status === 403 ? "forbidden"
  : status === 404 ? "not_found"
  : status === 409 ? "conflict"
  : status === 429 ? "rate_limited"
  : status >= 500 ? "upstream_unavailable"
  : "provider_rejected";

// The codes servers put in an error's extensions, by convention.
const saidCode = (error: any) => {
  const code = String(error?.extensions?.code ?? "").toUpperCase();
  if (code === "UNAUTHENTICATED") return "unauthorized";
  if (code === "FORBIDDEN") return "forbidden";
  if (code === "NOT_FOUND") return "not_found";
  if (/^(THROTTLED|RATE_LIMITED|TOO_MANY_REQUESTS)$/.test(code)) return "rate_limited";
  return /^(GRAPHQL_PARSE_FAILED|GRAPHQL_VALIDATION_FAILED|BAD_USER_INPUT)$/.test(code) ? "invalid_input" : "provider_rejected";
};

// Comments and strings out first, so a word inside one does not count.
const isMutation = (query: string) => /\bmutation\b/.test(query.replace(/"""[\s\S]*?"""|"(?:\\.|[^"\\])*"|#.*/g, ""));

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { url, token, header } = ctx.connections?.graphql ?? {};
  if (!url) throw new Error("the graphql connection has no url field");
  const writes = isMutation(input.query);
  if (writes && (ctx.stepStarts ?? 1) > 1) return { status: "maybe_done" };
  const auth: Record<string, string> = !token ? {} : header ? { [header]: token } : { authorization: `Bearer ${token}` };
  const maybe = writes ? "; the mutation may have run" : "";
  let status: number;
  let answer: any = null;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/graphql-response+json, application/json", ...auth },
      body: JSON.stringify({ query: input.query, variables: input.variables, operationName: input.operationName }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = res.status;
    const text = await res.text();
    try {
      answer = JSON.parse(text);
    } catch {} // a proxy's HTML page
  } catch (e: any) {
    // Never the error's own message: it can carry the address.
    throw fail("upstream_unavailable", `the GraphQL service did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${maybe}`);
  }
  const error = answer?.errors?.[0];
  const ok = status >= 200 && status < 300;
  if (ok && !error && answer?.data !== undefined) return { status: "done", data: answer.data };
  const said = String(error?.message ?? (ok ? "the answer is not GraphQL" : `HTTP ${status}`)).slice(0, 500);
  let code = ok && error ? saidCode(error) : ok ? "provider_rejected" : refusedCode(status);
  // A limit reached after another field of the mutation ran: rate_limited would say that nothing was done.
  const ran = writes && Object.values(answer?.data ?? {}).some((v) => v !== null);
  if (code === "rate_limited" && ran) code = "upstream_unavailable";
  throw fail(code, (token ? said.replaceAll(token, "***") : said) + (code === "upstream_unavailable" ? maybe : ""));
}
