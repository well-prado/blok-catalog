// sanity/query@1: runs a GROQ query on a Sanity dataset (GET /data/query/{dataset}; the same query as a POST body when
// the URL would be too long) and answers its result. Each param goes as $name=<JSON>.
import { sanity, type Ctx } from "../lib/client.ts";

type Input = { query: string; params?: Record<string, unknown>; perspective?: "published" | "drafts" | "raw" | "previewDrafts" };

// Sanity caps a GET's URL at about 11 kB: past this, the query goes as a POST body.
const MAX_GET = 8_000;

export default async function execute(input: Input, ctx: Ctx): Promise<{ result: unknown; ms?: number }> {
  const s = sanity(ctx);
  const params = Object.fromEntries(Object.entries(input.params ?? {}).map(([k, v]) => [k.replace(/^\$/, ""), v]));
  const qs = new URLSearchParams({ query: input.query });
  for (const [k, v] of Object.entries(params)) qs.set(`$${k}`, JSON.stringify(v));
  const extra = new URLSearchParams();
  if (input.perspective) extra.set("perspective", input.perspective);
  const path = `/data/query/${s.dataset}`;
  const body =
    qs.toString().length > MAX_GET
      ? await s.send("POST", path, extra, { query: input.query, params })
      : await s.send("GET", path, new URLSearchParams([...qs, ...extra]));
  const out: { result: unknown; ms?: number } = { result: body.result ?? null };
  if (typeof body.ms === "number") out.ms = body.ms;
  return out;
}
