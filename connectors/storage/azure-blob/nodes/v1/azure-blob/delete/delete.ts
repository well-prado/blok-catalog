// azure-blob/delete@1: deletes a blob of the connection's container (Delete Blob, its snapshots included). A blob that
// is not there answers deleted: false, so a replayed step answers the same without an error.
import { call, checkKey, failure, ready, type Ctx } from "../lib/azure";

type Input = { key: string };
type Output = { key: string; deleted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const key = checkKey(input.key);
  const r = ready(ctx);
  const res = await call(r, "DELETE", key, `delete ${key}`, { "x-ms-delete-snapshots": "include" });
  if (res.status === 202 || res.status === 200) {
    await res.body?.cancel();
    return { key, deleted: true };
  }
  if (res.status === 404) {
    const e = await failure(res, `delete ${key}`);
    if (/BlobNotFound/.test(e.message)) return { key, deleted: false };
    throw e;
  }
  throw await failure(res, `delete ${key}`);
}
