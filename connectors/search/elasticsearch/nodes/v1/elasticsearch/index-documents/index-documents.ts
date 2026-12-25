// elasticsearch/index-documents@1: A batch with a refused document fails and names it; the good ones were written,
// and repeating the batch is safe.
import { fail, type Ctx, bulk } from "../lib/client.ts";

type Input = { index: string; documents: Record<string, unknown>[]; idField?: string; waitVisible?: boolean };
type Output = { status: "done"; count: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const field = input.idField ?? "id";
  const lines = input.documents.flatMap((doc) => {
    if (doc[field] === undefined || doc[field] === null) throw fail("invalid_input", `every document needs ${field}`);
    return [{ index: { _id: String(doc[field]) } }, doc];
  });
  return { status: "done", count: await bulk(ctx, input.index, lines, input.waitVisible) };
}
