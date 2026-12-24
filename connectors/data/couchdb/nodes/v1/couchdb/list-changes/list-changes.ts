// couchdb/list-changes@1: Lists what changed in a database since a point; keep `since` for the next time.
import { call, type Ctx, at, bodyOf } from "../lib/client.ts";

type Input = { database: string; since?: string; limit?: number; withDocuments?: boolean };
type Output = {
  changes: { id: string; rev: string; deleted: boolean; document: unknown }[];
  since: string;
  pending: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `${at(input.database)}/_changes`, { query: { since: input.since, limit: input.limit ?? 100, include_docs: input.withDocuments } });
  return {
    changes: data.results.map((x: any) => ({ id: x.id, rev: x.changes[0].rev, deleted: x.deleted === true, document: x.doc && !x.deleted ? bodyOf(x.doc) : null })),
    since: String(data.last_seq), pending: data.pending ?? 0,
  };
}
