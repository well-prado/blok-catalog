// couchdb/get-document@1: Reads a document.
import { call, type Ctx, at, bodyOf } from "../lib/client.ts";

type Input = { database: string; id: string };
type Output = { document: unknown; rev: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", at(input.database, input.id));
  return { document: bodyOf(data), rev: data._rev };
}
