// deepl/translate@1: texts into one target language with DeepL's POST /v2/translate. The key travels only in the
// Authorization header (DeepL-Auth-Key); a key ending in ":fx" belongs to the Free API, whose host differs.

type Input = {
  text: string[];
  targetLang: string;
  sourceLang?: string;
  formality?: "default" | "more" | "less" | "prefer_more" | "prefer_less";
  tagHandling?: "xml" | "html";
  context?: string;
};
type Ctx = { connections?: { deepl?: { authKey?: string; apiBase?: string } } };
type Output = { translations: { text: string; detectedSourceLang?: string }[] };

const TIMEOUT_MS = 15_000;
const MAX_BYTES = 128 * 1024; // DeepL's limit on a request body
const LANG = /^[A-Za-z]{2}(-[A-Za-z]{2,4})?$/;
// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

export const apiBase = (authKey: string, apiBase?: string) =>
  (apiBase ?? (authKey.endsWith(":fx") ? "https://api-free.deepl.com" : "https://api.deepl.com")).replace(/\/+$/, "");

export function body(input: Input) {
  if (!Array.isArray(input.text) || input.text.length < 1 || input.text.length > 50 || input.text.some((t) => typeof t !== "string"))
    throw fail("invalid_input", "text must be 1 to 50 strings");
  if (!LANG.test(input.targetLang ?? "")) throw fail("invalid_input", "targetLang is not a language code (e.g. PT-BR)");
  if (input.sourceLang !== undefined && !/^[A-Za-z]{2}$/.test(input.sourceLang))
    throw fail("invalid_input", "sourceLang is not a language code (e.g. EN)");
  const out: Record<string, unknown> = { text: input.text, target_lang: input.targetLang.toUpperCase() };
  if (input.sourceLang) out.source_lang = input.sourceLang.toUpperCase();
  if (input.formality) out.formality = input.formality;
  if (input.tagHandling) out.tag_handling = input.tagHandling;
  if (input.context) out.context = input.context;
  const json = JSON.stringify(out);
  if (new TextEncoder().encode(json).length > MAX_BYTES) throw fail("invalid_input", "the texts are over DeepL's 128 KiB per request: split them");
  return json;
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.deepl;
  if (!conn?.authKey) throw new Error("the deepl connection has no authKey field");
  const payload = body(input);

  let res: Response;
  let text: string;
  try {
    res = await fetch(`${apiBase(conn.authKey, conn.apiBase)}/v2/translate`, {
      method: "POST",
      headers: { authorization: `DeepL-Auth-Key ${conn.authKey}`, "content-type": "application/json" },
      body: payload,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    if (e?.name === "TimeoutError") throw fail("timeout", `DeepL did not answer in ${TIMEOUT_MS / 1000} s`);
    throw fail("upstream_unavailable", `DeepL could not be reached (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name ?? "network error"})`);
  }
  let parsed: any = null;
  try {
    parsed = JSON.parse(text);
  } catch {}
  if (res.status === 200 && Array.isArray(parsed?.translations)) {
    return {
      translations: parsed.translations.map((t: any) =>
        typeof t?.detected_source_language === "string"
          ? { text: String(t.text ?? ""), detectedSourceLang: t.detected_source_language }
          : { text: String(t?.text ?? "") },
      ),
    };
  }
  const said = (typeof parsed?.message === "string" && parsed.message ? parsed.message : `HTTP ${res.status}`).split(conn.authKey).join("***");
  // DeepL answers a wrong key, or a Free key on the Pro host, with 403.
  if (res.status === 401 || res.status === 403) throw fail("unauthorized", `DeepL refused the key: ${said}`);
  if (res.status === 456) throw fail("quota_exceeded", `DeepL's character quota for this billing period is used up: ${said}`);
  if (res.status === 429 || res.status === 529) throw fail("rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  if (res.status >= 400 && res.status < 500) throw fail("invalid_input", said);
  throw fail("upstream_unavailable", `${said} (HTTP ${res.status})`);
}
