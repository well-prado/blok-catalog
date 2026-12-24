// s3/copy-object@1: copies an object inside the bucket with Bun's built-in S3 client, streaming it through the worker,
// and with move deletes the source after the copy is whole.
import { client, fail, type Ctx, s3Failure } from "../lib/client";

type Input = { from: string; to: string; move?: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<{ key: string; size: number }> {
  const s3 = client(ctx.connections?.s3);
  if (input.from === input.to) throw fail("invalid_input", "from and to are the same key");
  const what = `copy ${input.from} to ${input.to}`;
  let source: { size: number; type: string };
  try {
    source = await s3.stat(input.from);
  } catch (e) {
    const failed = s3Failure(e, what);
    // An earlier start of this step may have moved it already.
    if (failed?.code !== "not_found" || !input.move || (ctx.stepStarts ?? 1) === 1) throw failed;
    const done = await s3.stat(input.to).catch(() => null);
    if (!done) throw failed;
    return { key: input.to, size: done.size };
  }
  try {
    await s3.write(input.to, s3.file(input.from), { type: source.type });
    if (input.move) await s3.delete(input.from);
    return { key: input.to, size: source.size };
  } catch (e) {
    throw s3Failure(e, what);
  }
}
