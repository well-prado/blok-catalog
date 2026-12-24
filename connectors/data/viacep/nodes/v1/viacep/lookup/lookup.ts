// viacep/lookup@1: a Brazilian postal code (CEP) on ViaCEP, GET /ws/{cep}/json/. ViaCEP answers an unknown CEP with
// 200 {"erro": true} (or "true"), which is not_found. Public data, no key, no effect: the viacep connection is
// optional and only carries apiBase (a mirror, or the fake in tests).

type Input = { cep: string };
type Ctx = { connections?: { viacep?: { apiBase?: string } | null } | null };
type Output = {
  cep: string;
  street: string | null;
  complement: string | null;
  neighborhood: string | null;
  city: string;
  state: string;
  stateName: string | null;
  region: string | null;
  ibgeCode: string | null;
  ddd: string | null;
};

const DEFAULT_BASE = "https://viacep.com.br";
const TIMEOUT_MS = 15_000;

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

function cleanCep(cep: string): string {
  const m = /^\s*(\d{5})-?(\d{3})\s*$/.exec(String(cep ?? ""));
  if (!m) throw fail("invalid_input", "cep must have 8 digits (12345678 or 12345-678)");
  return m[1]! + m[2]!;
}

async function get(ctx: Ctx, path: string): Promise<any> {
  const base = (ctx.connections?.viacep?.apiBase || DEFAULT_BASE).replace(/\/+$/, "");
  let res: Response;
  let body: string;
  try {
    res = await fetch(base + path, {
      headers: { accept: "application/json", "user-agent": "blok-catalog-viacep" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    body = await res.text();
  } catch (e: any) {
    const why = e?.name === "TimeoutError" ? `no answer in ${TIMEOUT_MS / 1000} s` : String(e?.code ?? e?.name ?? "network error");
    throw fail("upstream_unavailable", `ViaCEP did not answer (${why})`);
  }
  // ViaCEP answers a malformed CEP with an HTML 400 page: no words of its own to pass on.
  if (res.status === 400 || res.status === 422) throw fail("invalid_input", "ViaCEP refused the CEP format (HTTP 400)");
  if (res.status === 404) throw fail("not_found", "ViaCEP has no such CEP");
  if (res.status === 429) {
    const after = res.headers.get("retry-after");
    throw fail("rate_limited", `ViaCEP answered HTTP 429${after ? ` (retry after ${after} s)` : ""}`);
  }
  if (!res.ok) throw fail("upstream_unavailable", `ViaCEP answered HTTP ${res.status}`);
  try {
    const parsed = JSON.parse(body);
    if (parsed && typeof parsed === "object") return parsed;
  } catch {}
  throw fail("upstream_unavailable", `ViaCEP answered HTTP ${res.status} without a JSON object`);
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const cep = cleanCep(input.cep);
  const b = await get(ctx, `/ws/${cep}/json/`);
  if (b.erro === true || b.erro === "true") throw fail("not_found", `ViaCEP has no CEP ${cep}`);
  return {
    cep: String(b.cep ?? "").replace(/\D/g, "") || cep,
    street: text(b.logradouro),
    complement: text(b.complemento),
    neighborhood: text(b.bairro),
    city: text(b.localidade) ?? "",
    state: text(b.uf) ?? "",
    stateName: text(b.estado),
    region: text(b.regiao),
    ibgeCode: text(b.ibge),
    ddd: text(b.ddd),
  };
}
