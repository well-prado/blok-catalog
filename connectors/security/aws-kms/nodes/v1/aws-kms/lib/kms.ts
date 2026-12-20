// The AWS KMS JSON API for the aws-kms nodes: POST / with X-Amz-Target TrentService.<Operation>, content type
// application/x-amz-json-1.1, signed with SigV4 (./sigv4.ts). Errors come back as {__type, message}: each becomes one
// of the catalog's common codes. No key, token, signature or URL ever goes into an error.
import { type Answer, fail, refuse, send } from "./http.ts";
import { sign } from "./sigv4.ts";

export { fail };
export type Conn = { accessKeyId?: string; secretAccessKey?: string; sessionToken?: string; region?: string; apiBase?: string };
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { kms?: Conn } };

export const ERRORS = ["invalid_input", "unauthorized", "forbidden", "not_found", "provider_rejected", "rate_limited", "upstream_unavailable", "timeout"] as const;
export const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
export const ALGORITHMS = ["SYMMETRIC_DEFAULT", "RSAES_OAEP_SHA_1", "RSAES_OAEP_SHA_256", "SM2PKE"] as const;

const BY_TYPE: Record<string, string> = {
  NotFoundException: "not_found",
  InvalidCiphertextException: "invalid_input",
  IncorrectKeyException: "invalid_input",
  InvalidKeyUsageException: "invalid_input",
  InvalidGrantTokenException: "invalid_input",
  ValidationException: "invalid_input",
  SerializationException: "invalid_input",
  DisabledException: "provider_rejected",
  KMSInvalidStateException: "provider_rejected",
  AccessDeniedException: "forbidden",
  UnrecognizedClientException: "unauthorized",
  InvalidSignatureException: "unauthorized",
  IncompleteSignature: "unauthorized",
  MissingAuthenticationToken: "unauthorized",
  ExpiredTokenException: "unauthorized",
  InvalidClientTokenId: "unauthorized",
  ThrottlingException: "rate_limited",
  KeyUnavailableException: "upstream_unavailable",
  DependencyTimeoutException: "upstream_unavailable",
  KMSInternalException: "upstream_unavailable",
};

export function connection(ctx: Ctx) {
  const c = ctx.connections?.kms;
  for (const f of ["accessKeyId", "secretAccessKey", "region"] as const) if (!c?.[f]) throw new Error(`the kms connection has no ${f} field`);
  if (!/^[a-z]{2}(?:-[a-z]+)+-\d{1,2}$/.test(c!.region!)) throw new Error("the kms connection's region must look like us-east-1");
  return c as Required<Pick<Conn, "accessKeyId" | "secretAccessKey" | "region">> & Conn;
}

// AWS's type (com.amazonaws.kms#NotFoundException → NotFoundException) and the first line of its message.
function said(a: Answer) {
  const type = String(a.body?.__type ?? a.headers.get("x-amzn-errortype") ?? "").split("#").pop()!.split(":")[0]!;
  const message = String(a.body?.message ?? a.body?.Message ?? "").split(/\r?\n/)[0]!;
  return { type, text: [type, message].filter(Boolean).join(": ") || `HTTP ${a.status}` };
}

export async function call(ctx: Ctx, operation: "Encrypt" | "Decrypt", payload: Record<string, unknown>): Promise<any> {
  const c = connection(ctx);
  const url = `${(c.apiBase ?? `https://kms.${c.region}.amazonaws.com`).replace(/\/+$/, "")}/`;
  const body = JSON.stringify(payload);
  const headers = sign(
    { method: "POST", url, body, headers: { "content-type": "application/x-amz-json-1.1", "x-amz-target": `TrentService.${operation}` } },
    { accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey, sessionToken: c.sessionToken },
    c.region,
    "kms",
  );
  delete headers.host; // fetch sets it from the URL, the same value that was signed
  const a = await send(url, { method: "POST", headers, body });
  if (a.status === 200) return a.body;
  const { type, text } = said(a);
  const code = BY_TYPE[type];
  if (code === "rate_limited") throw fail(code, `AWS KMS: ${text} (HTTP ${a.status}; retry after ${a.headers.get("retry-after") ?? "a few"} s)`);
  if (code) throw fail(code, `AWS KMS: ${text} (HTTP ${a.status})`);
  refuse(a, text, ERRORS);
}

export function check(input: { keyId?: string; encryptionContext?: Record<string, string>; algorithm?: string }) {
  if (input.keyId !== undefined && !/^[A-Za-z0-9:/_-]{1,2048}$/.test(input.keyId))
    throw fail("invalid_input", `"${input.keyId}" is not a key id, key ARN, alias name or alias ARN`);
  for (const [k, v] of Object.entries(input.encryptionContext ?? {}))
    if (typeof v !== "string") throw fail("invalid_input", `encryptionContext "${k}" must be a string`);
  if (input.algorithm !== undefined && !(ALGORITHMS as readonly string[]).includes(input.algorithm))
    throw fail("invalid_input", `algorithm must be one of ${ALGORITHMS.join(", ")}`);
}
