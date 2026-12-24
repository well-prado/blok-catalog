// couchdb/save-document@1: Creates a document, or changes the one whose rev you give; any other is conflict. A
// repeated step finds what it wrote.
import { call, type Ctx, at, bodyOf, same } from "../lib/client.ts";

type Input = { database: string; id: string; document: Record<string, unknown>; rev?: string; overwrite?: boolean };
type Output = { rev: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const path = at(input.database, input.id);
  const missing = (e: any) => { if (e.code !== "not_found") throw e; return null; };
  let rev = input.rev;
  if (input.overwrite) rev = (await call(ctx, "HEAD", path).catch(missing))?.headers.get("etag")?.replace(/^W\/|"/g, "") ?? undefined;
  try {
    return { rev: (await call(ctx, "PUT", path, { query: { rev }, json: bodyOf(input.document) })).data.rev };
  } catch (e: any) {
    if (e.code !== "conflict" || (ctx.stepStarts ?? 1) === 1) throw e;
    const { data } = await call(ctx, "GET", path);
    if (!same(input.document, data)) throw e;
    return { rev: data._rev };
  }
}
