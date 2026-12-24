// The rekognition nodes' one call to Amazon Rekognition: the credential from the step's `rekognition` connection,
// a timeout, and its refusals mapped to the catalog's common codes (STANDARD.md). No message carries a secret.
import { sign } from "./sigv4.ts";

export type Conn = { region?: string; accessKeyId?: string; secretAccessKey?: string; sessionToken?: string; apiBase?: string };
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { rekognition?: Conn } };
export type Send = {
  query?: Record<string, unknown>; // undefined values are left out
  json?: unknown;
  form?: Record<string, unknown>;
  body?: BodyInit;
  headers?: Record<string, string>;
  write?: boolean; // the service takes no idempotency key: a lost answer may hide a write that happened
};
export type Answer = { status: number; headers: Headers; bytes: Uint8Array; data: any };

const TIMEOUT_MS = 60_000;

// "(retry after N s)" in a rate_limited message also goes to BLOK as retryAfterMs: the run tries again only after it.
const waitOf = (code: string, message: string) => {
  const s = code === "rate_limited" ? Number(/retry after (\d+(?:\.\d+)?) s\b/.exec(message)?.[1]) : 0;
  return s > 0 ? { retryAfterMs: Math.ceil(s * 1000) } : {};
};
export const fail = (code: string, message: string) => Object.assign(new Error(message), { code, ...waitOf(code, message) });

export function connection(ctx: Ctx): Conn {
  const conn = ctx.connections?.rekognition;
  if (!conn?.region) throw new Error("the rekognition connection has no region field");
  if (!conn?.accessKeyId) throw new Error("the rekognition connection has no accessKeyId field");
  if (!conn?.secretAccessKey) throw new Error("the rekognition connection has no secretAccessKey field");
  return conn;
}

// A refused request's HTTP status as the catalog's common code.
const refusedCode = (status: number) =>
  status === 400 || status === 413 || status === 422 ? "invalid_input"
  : status === 401 ? "unauthorized"
  : status === 402 ? "provider_rejected"
  : status === 403 ? "forbidden"
  : status === 404 || status === 410 ? "not_found"
  : status === 409 || status === 412 ? "conflict"
  : status === 429 ? "rate_limited"
  : status >= 500 || status === 408 ? "upstream_unavailable"
  : "provider_rejected";

const pairs = (o: Record<string, unknown> = {}) =>
  new URLSearchParams(Object.entries(o).flatMap(([k, v]) => (v === undefined || v === null ? [] : [[k, String(v)]])));

const parse = (bytes: Uint8Array): any => {
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null; // not JSON: a file, an empty answer, or a proxy's HTML page
  }
};

// AWS answers most refusals with HTTP 400: what went wrong is in __type.
const TYPES: [RegExp, string][] = [
  [/AccessDenied|NotAuthorized/, "forbidden"],
  [/UnrecognizedClient|InvalidSignature|InvalidClientTokenId|ExpiredToken|MissingAuthenticationToken|IncompleteSignature/, "unauthorized"],
  [/NotFound|DoesNotExist|NonExistent/, "not_found"],
  [/Throttl|ThroughputExceeded|TooManyRequests|RequestLimitExceeded|LimitExceededException/, "rate_limited"],
  [/ConditionalCheckFailed|Conflict|InProgress/, "conflict"],
  [/InternalServer|InternalFailure|ServiceUnavailable/, "upstream_unavailable"],
];
const classify = (status: number, data: any): string | undefined =>
  status < 400 ? undefined : TYPES.find(([type]) => type.test(String(data?.__type ?? "")))?.[1];

// The service's one endpoint: the operation goes in a header.
export const ask = async (ctx: Ctx, operation: string, json: unknown, write = false) =>
  (await call(ctx, "POST", "/", { json, write, headers: { "x-amz-target": `RekognitionService.${operation}`, "content-type": "application/x-amz-json-1.1" } })).data;

// A picture by its bytes, or a file in S3 in the connection's region.
export const imageOf = (x: { contentBase64?: string; s3?: { bucket: string; key: string } }) => {
  if ((x.contentBase64 === undefined) === (x.s3 === undefined)) throw fail("invalid_input", "give either contentBase64 or s3");
  return x.s3 ? { S3Object: { Bucket: x.s3.bucket, Name: x.s3.key } } : { Bytes: x.contentBase64 };
};

export async function call(ctx: Ctx, method: string, path: string, send: Send = {}): Promise<Answer> {
  const conn = connection(ctx);
  const base = (conn.apiBase ?? `https://rekognition.${conn.region}.amazonaws.com`).replace(/\/+$/, "");
  const query = pairs(send.query).toString();
  const headers: Record<string, string> = { accept: "application/json" };
  let body = send.body;
  if (send.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(send.json);
  } else if (send.form) {
    headers["content-type"] = "application/x-www-form-urlencoded";
    body = pairs(send.form).toString();
  }
  Object.assign(headers, send.headers); // before signing: AWS wants every x-amz-* header signed
  const { region, accessKeyId, secretAccessKey, sessionToken } = conn as Required<Conn>;
  Object.assign(headers, sign({ method, url: `${base}${path}${query ? `?${query}` : ""}`, headers, body: String(body ?? ""), region, service: "rekognition", date: new Date() }, { accessKeyId, secretAccessKey, sessionToken }));
  const maybe = send.write ? "; the write may have happened" : "";
  for (let tries = 1; ; tries++) {
    let res: Response;
    let bytes: Uint8Array;
    try {
      res = await fetch(`${base}${path}${query ? `?${query}` : ""}`, {
        method,
        headers: { ...headers, ...send.headers },
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      bytes = new Uint8Array(await res.arrayBuffer());
    } catch (e: any) {
      // Never the error's own message: it can carry the URL.
      if (e?.name === "TimeoutError") throw fail("timeout", "Amazon Rekognition did not answer in time");
      throw fail("upstream_unavailable", `Amazon Rekognition did not answer (${e?.name === "TimeoutError" ? "timeout" : e?.code ?? e?.name})${maybe}`);
    }
    // A 429 did nothing, so one short wait is safe even for a write that may not be sent twice.
    const wait = Number(res.headers.get("retry-after") ?? NaN);
    if (res.status === 429 && tries === 1 && wait <= 5) {
      await new Promise((r) => setTimeout(r, wait * 1000));
      continue;
    }
    const data = parse(bytes);
    const code = classify(res.status, data) ?? (res.ok ? null : refusedCode(res.status));
    if (!code) return { status: res.status, headers: res.headers, bytes, data };
    let said = String((data?.message ?? data?.Message) ?? `HTTP ${res.status}`).slice(0, 500);
    for (const secret of [conn.secretAccessKey, conn.sessionToken]) if (secret) said = said.replaceAll(secret, "***");
    if (code === "rate_limited" && res.headers.get("retry-after")) said += ` (retry after ${res.headers.get("retry-after")} s)`;
    throw fail(code, code === "upstream_unavailable" ? `${said}${maybe}` : said);
  }
}
