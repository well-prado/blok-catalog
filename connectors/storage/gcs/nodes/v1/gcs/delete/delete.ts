// gcs/delete@1: deletes an object of the connection's bucket (JSON API). An object that is not there answers
// deleted: false, so a replayed step answers the same without an error; a bucket that is not there is not_found.
import { call, checkKey, failure, ready, type Ctx } from "../lib/gcs";

type Input = { key: string };
type Output = { key: string; deleted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const key = checkKey(input.key);
  const r = ready(ctx);
  const url = `${r.base}/storage/v1/b/${encodeURIComponent(r.bucket)}/o/${encodeURIComponent(key)}`;
  const res = await call(r, url, { method: "DELETE" }, `delete ${key}`);
  if (res.ok) {
    await res.body?.cancel();
    return { key, deleted: true };
  }
  const e = await failure(res, `delete ${key}`);
  if (res.status === 404 && !/bucket does not exist/i.test(e.message)) return { key, deleted: false };
  throw e;
}
