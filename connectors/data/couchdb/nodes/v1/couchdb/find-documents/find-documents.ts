// couchdb/find-documents@1: Finds documents with a Mango selector.
import { call, type Ctx, at } from "../lib/client.ts";

type Input = {
  database: string;
  selector: Record<string, unknown>;
  fields?: string[];
  sort?: unknown[];
  limit?: number;
  cursor?: string;
};
type Output = { documents: unknown[]; cursor: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const limit = input.limit ?? 25;
  const { data } = await call(ctx, "POST", `${at(input.database)}/_find`, { json: { selector: input.selector, fields: input.fields, sort: input.sort, limit, bookmark: input.cursor } });
  return { documents: data.docs, cursor: data.docs.length === limit ? data.bookmark : null };
}
