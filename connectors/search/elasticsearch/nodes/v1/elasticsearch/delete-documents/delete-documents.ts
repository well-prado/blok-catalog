// elasticsearch/delete-documents@1: Deletes documents by id; one that is not there is no error.
import { type Ctx, bulk } from "../lib/client.ts";

type Input = { index: string; ids: string[]; waitVisible?: boolean };
type Output = { status: "done"; count: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  return { status: "done", count: await bulk(ctx, input.index, input.ids.map((_id) => ({ delete: { _id } })), input.waitVisible) };
}
