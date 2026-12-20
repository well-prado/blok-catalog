// s3/delete-object@1: deletes an object with Bun's built-in S3 client; implements storage/delete@1. S3 answers a delete
// of a missing key as a success, so a replayed step (ctx.stepStarts > 1) simply deletes again, and `deleted: true`
// says the key holds nothing now (S3 does not say whether it held something before).
import { client, type Ctx, s3Failure } from "../lib/client";

type Output = { key: string; deleted: true };

export default async function execute(input: { key: string }, ctx: Ctx): Promise<Output> {
  const s3 = client(ctx.connections?.s3);
  try {
    await s3.delete(input.key);
    return { key: input.key, deleted: true };
  } catch (e) {
    throw s3Failure(e, `delete ${input.key}`);
  }
}
