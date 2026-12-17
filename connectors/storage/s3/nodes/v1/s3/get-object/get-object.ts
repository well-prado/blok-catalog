// s3/get-object@1: reads an object as text or base64, with Bun's built-in S3 client. A missing key is s3_not_found.
// Keys come only from the step's `s3` connection. Reads change nothing, so a replayed step just reads again.
import { S3Client } from "bun";

type Input = { key: string; as?: "text" | "base64" };
type Conn = { accessKeyId?: string; secretAccessKey?: string; bucket?: string; region?: string; endpoint?: string };
type Ctx = { connections?: { s3?: Conn } };
type Output = { key: string; size: number; text?: string; base64?: string };

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

function client(conn: Conn = {}) {
  for (const f of ["accessKeyId", "secretAccessKey", "bucket"] as const)
    if (!conn[f]) throw new Error(`the s3 connection has no ${f} field`);
  const { accessKeyId, secretAccessKey, bucket, region, endpoint } = conn;
  return new S3Client({ accessKeyId, secretAccessKey, bucket, region, endpoint });
}

// Bun's S3Error carries S3's own code (AccessDenied, SlowDown, …) or Bun's for a lost connection (ConnectionRefused,
// ConnectionClosed, …), and no HTTP status: the code decides. The message never carries the secret.
function s3Failure(e: any, what: string) {
  if (e?.name !== "S3Error") return e;
  const code = String(e.code);
  if (code === "SlowDown" || code === "TooManyRequests") return fail("s3_rate_limited", `S3 asked to slow down (${code}) on ${what}`);
  if (/^(InternalError|ServiceUnavailable|UnknownError|RequestTimeout|Connection\w*|FailedToOpenSocket|Timeout\w*|E[A-Z]+)$/.test(code))
    return fail("s3_unreachable", `S3 did not answer ${what} (${code})`);
  return fail("s3_refused", `S3 refused ${what} (${code}): ${e.message}`);
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const s3 = client(ctx.connections?.s3);
  let bytes: Uint8Array;
  try {
    bytes = await s3.file(input.key).bytes();
  } catch (e: any) {
    if (e?.name === "S3Error" && e.code === "NoSuchKey") throw fail("s3_not_found", `no object at ${input.key}`);
    throw s3Failure(e, `get ${input.key}`);
  }
  const body = input.as === "base64" ? { base64: Buffer.from(bytes).toString("base64") } : { text: new TextDecoder().decode(bytes) };
  return { key: input.key, size: bytes.length, ...body };
}
