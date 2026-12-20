// s3/put-object@1: writes an object, from text or base64, with Bun's built-in S3 client; implements storage/put@1.
// Keys come only from the step's `s3` connection. Writing the same bytes to the same key again leaves the same object,
// so a replayed step (ctx.stepStarts > 1) simply writes again.
import { client, type Ctx, fail, s3Failure } from "../lib/client";

type Input = { key: string; text?: string; base64?: string; body?: string; contentBase64?: string; contentType?: string };
type Output = { key: string; size: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const b64 = input.base64 ?? input.contentBase64;
  const body = b64 !== undefined ? Buffer.from(b64, "base64") : (input.text ?? input.body);
  if (body === undefined) throw fail("invalid_input", "s3/put-object needs text, body, base64 or contentBase64");
  const s3 = client(ctx.connections?.s3);
  try {
    const size = await s3.write(input.key, body, input.contentType ? { type: input.contentType } : {});
    return { key: input.key, size };
  } catch (e) {
    throw s3Failure(e, `put ${input.key}`);
  }
}
