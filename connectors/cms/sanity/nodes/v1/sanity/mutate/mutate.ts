// sanity/mutate@1: applies a list of mutations to a Sanity dataset in one transaction (POST /data/mutate/{dataset}
// ?returnIds=true&visibility=sync): create, createOrReplace, createIfNotExists, delete, patch. Answers the transaction
// id and each document's id and operation. A `create` without an `_id` gets one made from ctx.stepKey and becomes
// `createIfNotExists`, so a replayed step finds its document instead of creating a second one.
import { createHash } from "node:crypto";
import { fail, sanity, type Ctx } from "../lib/client.ts";

const KINDS = ["create", "createOrReplace", "createIfNotExists", "delete", "patch"];

type Input = { mutations: Record<string, unknown>[]; dryRun?: boolean };

// The same step and index always give the same id; Sanity ids are [a-zA-Z0-9._-].
export const stableId = (stepKey: string, i: number) => `blok-${createHash("sha256").update(`${stepKey}#${i}`).digest("hex").slice(0, 32)}`;

function keyed(m: Record<string, any>, i: number, stepKey?: string | null) {
  const doc = m.create;
  if (!stepKey || !doc || typeof doc !== "object" || doc._id) return m;
  return { createIfNotExists: { ...doc, _id: stableId(stepKey, i) } };
}

export default async function execute(input: Input, ctx: Ctx & { stepKey?: string | null }) {
  const s = sanity(ctx, { needToken: true });
  const mutations = input.mutations ?? [];
  if (!mutations.length) throw fail("invalid_input", "mutations must hold at least one mutation");
  mutations.forEach((m, i) => {
    const keys = m && typeof m === "object" ? Object.keys(m) : [];
    if (keys.length !== 1 || !KINDS.includes(keys[0]!)) throw fail("invalid_input", `mutation ${i} must have exactly one of ${KINDS.join(", ")}`);
  });
  const qs = new URLSearchParams({ returnIds: "true", visibility: "sync" });
  if (input.dryRun) qs.set("dryRun", "true");
  const sent = mutations.map((m, i) => keyed(m, i, ctx.stepKey));
  const body = await s.send("POST", `/data/mutate/${s.dataset}`, qs, { mutations: sent });
  return {
    transactionId: String(body.transactionId ?? ""),
    results: (body.results ?? []).map((r: any) => ({ id: String(r.id ?? ""), operation: String(r.operation ?? "") })),
  };
}
