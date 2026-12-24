// coda/delete-row@1: Deletes a row.
import { call, type Ctx, tablePath } from "../lib/client.ts";

type Input = { docId: string; table: string; rowId: string };
type Output = { requestId: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  return { requestId: (await call(ctx, "DELETE", `${tablePath(input)}/${encodeURIComponent(input.rowId)}`)).data.requestId };
}
