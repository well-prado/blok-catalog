// LaunchDarkly flag evaluation for one single-kind context, written from LaunchDarkly's public SDK evaluation
// documentation: on/off with offVariation, prerequisites, individual targets (targets and contextTargets), rules whose
// clauses all use the `in` operator (with negate and contextKind), and a fixed fallthrough variation.
//
// Not supported, on purpose (the node answers the caller's default with reason ERROR / UNSUPPORTED the moment the walk
// reaches one): percentage rollouts and experiments (a rule's or the fallthrough's `rollout`), clause operators other
// than `in` (startsWith, matches, lessThan, semVer..., segmentMatch), and multi-kind contexts.

export type Context = Record<string, unknown> & { key: string; kind?: string };
export type Reason = { kind: "OFF" | "TARGET_MATCH" | "RULE_MATCH" | "PREREQUISITE_FAILED" | "FALLTHROUGH" | "ERROR"; ruleIndex?: number; ruleId?: string; prerequisiteKey?: string; errorKind?: string; detail?: string };
export type Result = { value: unknown; variationIndex?: number; reason: Reason };

class Unsupported extends Error {}
class Cycle extends Error {}

type Flag = Record<string, any>;

function variation(flag: Flag, index: unknown, reason: Reason, fallback: unknown): Result {
  if (typeof index !== "number" || !Number.isInteger(index) || index < 0 || index >= (flag.variations ?? []).length)
    return { value: fallback, reason: { kind: "ERROR", errorKind: "MALFORMED_FLAG", detail: `variation ${JSON.stringify(index)} is not one of the flag's` } };
  return { value: flag.variations[index], variationIndex: index, reason };
}

function off(flag: Flag, reason: Reason, fallback: unknown): Result {
  if (flag.offVariation === null || flag.offVariation === undefined) return { value: fallback, reason };
  return variation(flag, flag.offVariation, reason, fallback);
}

function attrOf(ctx: Context, attribute: string): unknown {
  if (attribute === "key") return ctx.key;
  if (!attribute.startsWith("/")) return ctx[attribute];
  let cur: any = ctx;
  for (const part of attribute.slice(1).split("/").map((p) => p.replace(/~1/g, "/").replace(/~0/g, "~"))) {
    if (cur === null || typeof cur !== "object" || !Object.hasOwn(cur, part)) return undefined;
    cur = cur[part];
  }
  return cur;
}

function clauseMatches(clause: Record<string, any>, ctx: Context): boolean {
  if (clause.op !== "in") throw new Unsupported(`clause operator ${clause.op}`);
  const kind = ctx.kind ?? "user";
  const values: unknown[] = clause.values ?? [];
  let hit: boolean;
  if (clause.attribute === "kind") hit = values.includes(kind);
  else {
    if ((clause.contextKind ?? "user") !== kind) return false; // a clause about another kind never matches
    const v = attrOf(ctx, String(clause.attribute ?? ""));
    if (v === undefined || v === null) return false; // a missing attribute never matches, negate or not
    hit = Array.isArray(v) ? v.some((x) => values.includes(x)) : values.includes(v);
  }
  return clause.negate ? !hit : hit;
}

function targetMatch(flag: Flag, ctx: Context): number | null {
  const kind = ctx.kind ?? "user";
  const targets: any[] = flag.targets ?? [];
  const contextTargets: any[] = flag.contextTargets ?? [];
  if (!contextTargets.length) return kind === "user" ? (targets.find((t) => (t.values ?? []).includes(ctx.key))?.variation ?? null) : null;
  for (const ct of contextTargets) {
    const ctKind = ct.contextKind ?? "user";
    if (ctKind !== kind) continue;
    // A user target in contextTargets keeps its keys in targets, for older SDKs.
    const values = ctKind === "user" && !(ct.values ?? []).length ? (targets.find((t) => t.variation === ct.variation)?.values ?? []) : (ct.values ?? []);
    if (values.includes(ctx.key)) return ct.variation;
  }
  return null;
}

function walk(flags: Record<string, Flag>, key: string, ctx: Context, fallback: unknown, seen: string[]): Result {
  const flag = flags?.[key];
  if (!flag || typeof flag !== "object" || flag.deleted) return { value: fallback, reason: { kind: "ERROR", errorKind: "FLAG_NOT_FOUND" } };
  if (!flag.on) return off(flag, { kind: "OFF" }, fallback);

  for (const p of flag.prerequisites ?? []) {
    if (seen.includes(p.key)) throw new Cycle(`prerequisite cycle through ${p.key}`);
    const pre = flags[p.key];
    const res = walk(flags, p.key, ctx, undefined, [...seen, p.key]);
    if (res.reason.errorKind === "UNSUPPORTED") throw new Unsupported(`prerequisite ${p.key}: ${res.reason.detail}`);
    if (!pre || pre.deleted || !pre.on || res.variationIndex !== p.variation) return off(flag, { kind: "PREREQUISITE_FAILED", prerequisiteKey: String(p.key) }, fallback);
  }

  const target = targetMatch(flag, ctx);
  if (target !== null) return variation(flag, target, { kind: "TARGET_MATCH" }, fallback);

  const rules: any[] = flag.rules ?? [];
  for (let i = 0; i < rules.length; i++) {
    const rule = rules[i];
    if (!(rule.clauses ?? []).every((c: any) => clauseMatches(c, ctx))) continue;
    const reason: Reason = { kind: "RULE_MATCH", ruleIndex: i, ...(rule.id ? { ruleId: String(rule.id) } : {}) };
    if (rule.variation === undefined || rule.variation === null) throw new Unsupported(`rule ${i} serves a percentage rollout`);
    return variation(flag, rule.variation, reason, fallback);
  }

  const fall = flag.fallthrough ?? {};
  if (fall.variation === undefined || fall.variation === null) throw new Unsupported("the fallthrough is a percentage rollout");
  return variation(flag, fall.variation, { kind: "FALLTHROUGH" }, fallback);
}

export function evaluate(flags: Record<string, Flag>, key: string, ctx: Context, fallback: unknown): Result {
  try {
    if (ctx.kind === "multi") throw new Unsupported("multi-kind contexts");
    return walk(flags, key, ctx, fallback, [key]);
  } catch (e) {
    if (e instanceof Cycle) return { value: fallback, reason: { kind: "ERROR", errorKind: "MALFORMED_FLAG", detail: e.message } };
    if (!(e instanceof Unsupported)) throw e;
    return { value: fallback, reason: { kind: "ERROR", errorKind: "UNSUPPORTED", detail: e.message } };
  }
}
