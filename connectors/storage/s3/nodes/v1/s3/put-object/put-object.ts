// s3/put-object@1: writes an object, from text or base64, with Bun's built-in S3 client.
// Keys come only from the step's `s3` connection. Writing the same bytes to the same key again leaves the same object,
// so a replayed step (ctx.stepStarts > 1) simply writes again.
import { S3Client } from "bun";

type Input = { key: string; text?: string; base64?: string; contentType?: string };
type Conn = { accessKeyId?: string; secretAccessKey?: string; bucket?: string; region?: string; endpoint?: string };
type Ctx = { connections?: { s3?: Conn } };
type Output = { key: string; size: number };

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
  const body = input.base64 !== undefined ? Buffer.from(input.base64, "base64") : input.text;
  if (body === undefined) throw new Error("s3/put-object needs text or base64");
  const s3 = client(ctx.connections?.s3);
  try {
    const size = await s3.write(input.key, body, input.contentType ? { type: input.contentType } : {});
    return { key: input.key, size };
  } catch (e) {
    throw s3Failure(e, `put ${input.key}`);
  }
}
