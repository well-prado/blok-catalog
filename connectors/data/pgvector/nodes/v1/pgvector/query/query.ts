// pgvector/query@1 (vector/query@1): ORDER BY the distance, so an HNSW or IVFFlat index made for the metric is used. A
// read: a replayed step simply reads again.
import { tableOf, transaction, where, type Ctx, type Filter } from "../lib/pg.ts";

type Metric = "cosine" | "l2" | "inner_product";
type Input = { collection: string; vector: number[]; topK: number; filter?: Filter; metric?: Metric };
type Output = { matches: { id: string; score: number; metadata: unknown }[] };

// The operator, and the score of its distance (<#> answers the inner product with its sign changed).
const METRICS: Record<Metric, [string, (d: number) => number]> = {
  cosine: ["<=>", (d) => 1 - d],
  l2: ["<->", (d) => -d],
  inner_product: ["<#>", (d) => -d],
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const table = tableOf(input.collection);
  const [operator, score] = METRICS[input.metric ?? "cosine"];
  const params: unknown[] = [JSON.stringify(input.vector), input.topK];
  const filter = where(input.filter, params);
  const rows: { id: string; distance: number; metadata: unknown }[] = await transaction(ctx, "READ ONLY", async (run) => {
    if (input.filter) {
      // An index finds the nearest first and filters after, so it may come back short: pgvector 0.8 goes on looking only
      // when asked to. Its settings are there only once the extension is loaded, hence the first query.
      await run("SELECT '[1]'::vector");
      await run("SELECT set_config(name, 'strict_order', true) FROM pg_settings WHERE name = 'hnsw.iterative_scan'");
      await run("SELECT set_config(name, 'relaxed_order', true) FROM pg_settings WHERE name = 'ivfflat.iterative_scan'");
    }
    return run(
      `SELECT id::text AS id, embedding ${operator} $1::text::vector AS distance, metadata FROM ${table}
       WHERE ${filter} ORDER BY embedding ${operator} $1::text::vector LIMIT $2::int`,
      params,
    );
  });
  const matches = rows.map((r) => ({ id: r.id, score: score(Number(r.distance)), metadata: r.metadata ?? {} }));
  return { matches: matches.sort((a, b) => b.score - a.score) };
}
