// The one place the contentful nodes talk to Contentful's Content Delivery API (https://cdn.contentful.com, or the
// Preview API at https://preview.contentful.com through apiBase): `contentful(ctx)` reads the connection (spaceId,
// accessToken; environment optional, default master) and `entries(params)` answers GET
// /spaces/{space}/environments/{env}/entries with its items and includes shaped for workflows, or throws one of the
// contracts' common error codes. Never put the token in an error message.

export type Conn = { spaceId?: string; environment?: string; accessToken?: string; apiBase?: string };
export type Ctx = { connections?: { contentful?: Conn } };

const TIMEOUT_MS = 10_000;

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

// Contentful's error ids ({sys: {type: "Error", id}, message}) to the common codes; the status decides the rest.
function codeFor(status: number, id: string) {
  if (status === 401 || id === "AccessTokenInvalid") return "unauthorized";
  if (status === 403 || id === "AccessDenied") return "forbidden";
  if (status === 404 || id === "NotFound") return "not_found";
  if (status === 429 || id === "RateLimitExceeded") return "rate_limited";
  if (status >= 500) return "upstream_unavailable";
  return "invalid_input";
}

export type Entry = { id: string; contentType: string; createdAt?: string; updatedAt?: string; locale?: string; revision?: number; tags: string[]; fields: unknown };
export type Asset = { id: string; title?: string; description?: string; url?: string; fileName?: string; mimeType?: string; size?: number; width?: number; height?: number; locale?: string };

const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
const num = (v: unknown) => (typeof v === "number" ? v : undefined);
const clean = <T extends Record<string, unknown>>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

export function entryOf(e: any): Entry {
  return clean({
    id: String(e?.sys?.id ?? ""),
    contentType: String(e?.sys?.contentType?.sys?.id ?? ""),
    createdAt: str(e?.sys?.createdAt),
    updatedAt: str(e?.sys?.updatedAt),
    locale: str(e?.sys?.locale),
    revision: num(e?.sys?.revision),
    tags: (e?.metadata?.tags ?? []).map((t: any) => String(t?.sys?.id ?? "")).filter(Boolean),
    fields: e?.fields ?? {},
  });
}

// An asset's file URL comes protocol-relative (//images.ctfassets.net/...): answered with https:.
export function assetOf(a: any): Asset {
  const f = a?.fields ?? {};
  const file = f.file ?? {};
  const url = str(file.url);
  return clean({
    id: String(a?.sys?.id ?? ""),
    title: str(f.title),
    description: str(f.description),
    url: url?.startsWith("//") ? `https:${url}` : url,
    fileName: str(file.fileName),
    mimeType: str(file.contentType),
    size: num(file.details?.size),
    width: num(file.details?.image?.width),
    height: num(file.details?.image?.height),
    locale: str(a?.sys?.locale),
  });
}

export function contentful(ctx: Ctx) {
  const conn = ctx.connections?.contentful;
  if (!conn?.accessToken) throw fail("unauthorized", "the contentful connection has no accessToken field");
  if (!conn.spaceId) throw fail("unauthorized", "the contentful connection has no spaceId field");
  const env = conn.environment || "master";
  if (!/^[a-z0-9_.-]+$/i.test(conn.spaceId) || !/^[a-z0-9_.-]+$/i.test(env))
    throw fail("unauthorized", "the contentful connection's spaceId or environment is not a Contentful id");
  const base = (conn.apiBase ?? "https://cdn.contentful.com").replace(/\/+$/, "");
  const url = `${base}/spaces/${conn.spaceId}/environments/${env}/entries`;
  const token = conn.accessToken;

  return async function entries(params: URLSearchParams) {
    let res: Response;
    let text: string;
    try {
      res = await fetch(`${url}?${params}`, {
        headers: { authorization: `Bearer ${token}`, accept: "application/json" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      text = await res.text();
    } catch (e: any) {
      if (e?.name === "TimeoutError") throw fail("timeout", `Contentful did not answer in ${TIMEOUT_MS / 1000} s`);
      throw fail("upstream_unavailable", `Contentful did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name ?? "network error"})`);
    }
    let body: any = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {}
    if (res.ok && Array.isArray(body?.items)) {
      const out: { total: number; skip: number; limit: number; items: Entry[]; includes?: { entries: Entry[]; assets: Asset[] } } = {
        total: Number(body.total ?? body.items.length),
        skip: Number(body.skip ?? 0),
        limit: Number(body.limit ?? body.items.length),
        items: body.items.map(entryOf),
      };
      if (body.includes) out.includes = { entries: (body.includes.Entry ?? []).map(entryOf), assets: (body.includes.Asset ?? []).map(assetOf) };
      return out;
    }
    const id = String(body?.sys?.id ?? "");
    const said = [id, typeof body?.message === "string" ? body.message : ""].filter(Boolean).join(": ") || `HTTP ${res.status}`;
    throw fail(res.ok ? "upstream_unavailable" : codeFor(res.status, id), said);
  };
}
