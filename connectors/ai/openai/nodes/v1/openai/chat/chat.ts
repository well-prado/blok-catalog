// openai/chat@1: one Chat Completions call (POST {apiBase}/chat/completions), on OpenAI or any OpenAI-compatible
// provider. The key comes only from the step's `openai` connection. The call changes nothing outside itself, so a
// restarted step simply asks again (it costs tokens, never a duplicate effect).

type Input = {
  model: string;
  messages: { role: string; content: unknown }[];
  temperature?: number;
  maxTokens?: number;
  jsonSchema?: Record<string, unknown>;
};
type Conn = { apiKey?: string; apiBase?: string; organization?: string };
type Ctx = { connections?: { openai?: Conn } };
type Output = {
  text: string;
  json?: unknown;
  refusal?: string;
  finishReason: string;
  usage: { inputTokens: number; outputTokens: number };
};

const TIMEOUT_MS = 300_000; // a long completion takes minutes; a contract timeoutMs, when the app sets one, cuts it first

const fail = (code: string, message: string, retryable: boolean) => Object.assign(new Error(message), { code, retryable });

// POSTs to the API and answers its JSON, or throws the declared code for what went wrong.
async function post(conn: Conn & { apiKey: string }, path: string, body: unknown): Promise<any> {
  const base = (conn.apiBase ?? "https://api.openai.com/v1").replace(/\/+$/, "");
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${base}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${conn.apiKey}`,
        ...(conn.organization ? { "openai-organization": conn.organization } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    throw fail("openai_unreachable", `OpenAI did not answer (${e?.code ?? e?.name})`, true);
  }
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {}
  if (res.ok && json) return json;
  const err = json?.error ?? {};
  // A 401 message echoes part of the key: never pass it on.
  const message = res.status === 401 ? "the API key was refused" : typeof err.message === "string" ? err.message : "no message";
  const said = `HTTP ${res.status} ${err.code ?? err.type ?? ""}: ${message}`.split(conn.apiKey).join("***");
  if (res.status === 429 && !/quota|credit|spend|usage_limit/.test(`${err.type} ${err.code}`))
    throw fail("openai_rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`, true);
  if (res.status === 503 || res.status === 529) throw fail("openai_overloaded", said, true);
  if (res.status >= 400 && res.status < 500 && res.status !== 408) throw fail("openai_refused", said, false);
  throw fail("openai_unreachable", said, true);
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.openai;
  if (!conn?.apiKey) throw new Error("the openai connection has no apiKey field");
  const res = await post({ ...conn, apiKey: conn.apiKey }, "/chat/completions", {
    model: input.model,
    messages: input.messages,
    temperature: input.temperature,
    max_completion_tokens: input.maxTokens,
    response_format: input.jsonSchema && {
      type: "json_schema",
      json_schema: { name: "output", schema: input.jsonSchema, strict: true },
    },
  });
  const choice = res.choices?.[0] ?? {};
  const out: Output = {
    text: typeof choice.message?.content === "string" ? choice.message.content : "",
    finishReason: String(choice.finish_reason ?? "unknown"),
    usage: { inputTokens: res.usage?.prompt_tokens ?? 0, outputTokens: res.usage?.completion_tokens ?? 0 },
  };
  if (typeof choice.message?.refusal === "string") out.refusal = choice.message.refusal;
  if (input.jsonSchema && out.text) {
    try {
      out.json = JSON.parse(out.text);
    } catch {} // cut by maxTokens: finishReason says so, and text keeps what came
  }
  return out;
}
