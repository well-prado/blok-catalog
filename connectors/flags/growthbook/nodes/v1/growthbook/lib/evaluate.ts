// GrowthBook feature evaluation, written from GrowthBook's public SDK specification (docs.growthbook.io/lib/build-your-own):
// the FNV-1a 32-bit hash (versions 1 and 2), bucket ranges, force rules with a condition, coverage or range (percentage
// rollouts), and experiment rules with weights, coverage or ranges, hashAttribute, seed and passthrough variations.
//
// Not supported, on purpose (the node answers source "unsupported" with the caller's default the moment a rule it
// reaches needs one): prerequisites (parentConditions), filters and namespaces, saved groups ($inGroup), sticky
// bucketing, contextual bandits, and condition operators other than $eq $ne $in $nin $exists $gt $gte $lt $lte $and
// $or $nor $not. Experiment exposure tracking is the caller's (the output says when a user is in an experiment).

export type Result = {
  value: unknown;
  on: boolean;
  source: "unknownFeature" | "defaultValue" | "force" | "experiment" | "unsupported";
  ruleId?: string;
  experimentKey?: string;
  variationId?: number;
  inExperiment?: boolean;
};

class Unsupported extends Error {}

export function fnv32a(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h += (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24);
  }
  return h >>> 0;
}

// A number in [0, 1) for this seed and value, or null for a hash version GrowthBook has not defined.
export function hash(seed: string, value: string, version: number): number | null {
  if (version === 2) return (fnv32a(String(fnv32a(seed + value))) % 10000) / 10000;
  if (version === 1) return (fnv32a(value + seed) % 1000) / 1000;
  return null;
}

export function bucketRanges(count: number, coverage = 1, weights?: number[]): [number, number][] {
  const cover = Math.min(1, Math.max(0, coverage));
  const equal = Array(count).fill(1 / count);
  let w = weights && weights.length === count ? weights : equal;
  const sum = w.reduce((a, b) => a + b, 0);
  if (sum < 0.99 || sum > 1.01) w = equal;
  let start = 0;
  return w.map((x) => {
    const range: [number, number] = [start, start + cover * x];
    start += x;
    return range;
  });
}

const inRange = (n: number, [start, end]: number[]) => n >= start! && n < end!;

function attr(attributes: Record<string, unknown>, path: string): unknown {
  let cur: any = attributes;
  for (const part of path.split(".")) {
    if (cur === null || typeof cur !== "object" || !Object.hasOwn(cur, part)) return undefined;
    cur = cur[part];
  }
  return cur;
}

// A missing attribute equals null, as in GrowthBook's SDKs.
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function compare(actual: unknown, expected: unknown, op: (c: number) => boolean): boolean {
  if (typeof actual === "number" && typeof expected === "number") return op(actual - expected);
  if (typeof actual === "string" && typeof expected === "string") return op(actual < expected ? -1 : actual > expected ? 1 : 0);
  return false;
}

function operator(op: string, actual: unknown, expected: any): boolean {
  switch (op) {
    case "$eq":
      return same(actual, expected);
    case "$ne":
      return !same(actual, expected);
    case "$in":
    case "$nin": {
      if (!Array.isArray(expected)) return false;
      const hit = Array.isArray(actual) ? actual.some((a) => expected.some((e: unknown) => same(a, e))) : expected.some((e: unknown) => same(actual, e));
      return op === "$in" ? hit : !hit;
    }
    case "$exists":
      return expected ? actual !== null && actual !== undefined : actual === null || actual === undefined;
    case "$gt":
      return compare(actual, expected, (c) => c > 0);
    case "$gte":
      return compare(actual, expected, (c) => c >= 0);
    case "$lt":
      return compare(actual, expected, (c) => c < 0);
    case "$lte":
      return compare(actual, expected, (c) => c <= 0);
    default:
      throw new Unsupported(`condition operator ${op}`);
  }
}

function valueMatches(actual: unknown, expected: unknown): boolean {
  if (expected && typeof expected === "object" && !Array.isArray(expected)) {
    const keys = Object.keys(expected);
    if (!keys.length) return true; // an empty object has no operators, so it passes
    if (keys.every((k) => k.startsWith("$"))) return keys.every((k) => operator(k, actual, (expected as any)[k]));
  }
  return same(actual, expected);
}

export function evalCondition(attributes: Record<string, unknown>, condition: Record<string, any>): boolean {
  for (const [key, expected] of Object.entries(condition ?? {})) {
    if (key === "$and") {
      if (!expected.every((c: any) => evalCondition(attributes, c))) return false;
    } else if (key === "$or") {
      if (expected.length && !expected.some((c: any) => evalCondition(attributes, c))) return false;
    } else if (key === "$nor") {
      if (!expected.length || expected.some((c: any) => evalCondition(attributes, c))) return false;
    } else if (key === "$not") {
      if (evalCondition(attributes, expected)) return false;
    } else if (key.startsWith("$")) {
      throw new Unsupported(`condition operator ${key}`);
    } else if (!valueMatches(attr(attributes, key), expected)) return false;
  }
  return true;
}

const isOn = (v: unknown) => v !== null && v !== undefined && v !== false && v !== 0 && v !== "";
const UNSUPPORTED_KEYS = ["parentConditions", "filters", "namespace", "contextualVariations", "contextualBanditRef"];

function hashValueOf(attributes: Record<string, unknown>, name: string): string | null {
  const v = attr(attributes, name);
  return v === null || v === undefined || v === "" ? null : String(v);
}

type Rule = Record<string, any>;

function forceRule(key: string, rule: Rule, attributes: Record<string, unknown>): boolean {
  if (rule.range === undefined && rule.coverage === undefined) return true;
  const hv = hashValueOf(attributes, rule.hashAttribute || "id");
  if (hv === null) return false;
  const n = hash(String(rule.seed ?? key), hv, rule.hashVersion ?? 1);
  if (n === null) return false;
  return rule.range ? inRange(n, rule.range) : n < rule.coverage;
}

function experimentRule(key: string, rule: Rule, attributes: Record<string, unknown>): { variation: number } | null {
  const variations: unknown[] = rule.variations;
  if (variations.length < 2) return null;
  const hv = hashValueOf(attributes, rule.hashAttribute || "id");
  if (hv === null) return null;
  const expKey = String(rule.key ?? key);
  const n = hash(String(rule.seed ?? expKey), hv, rule.hashVersion ?? 1);
  if (n === null) return null;
  const ranges: number[][] = rule.ranges ?? bucketRanges(variations.length, rule.coverage ?? 1, rule.weights);
  const variation = ranges.findIndex((r) => inRange(n, r));
  if (variation < 0 || rule.meta?.[variation]?.passthrough) return null;
  return { variation };
}

export function evaluate(features: Record<string, any>, key: string, attributes: Record<string, unknown>, fallback: unknown): Result {
  const feature = features?.[key];
  if (!feature || typeof feature !== "object") return { value: fallback ?? null, on: isOn(fallback), source: "unknownFeature" };
  const rules: Rule[] = Array.isArray(feature.rules) ? feature.rules : [];
  for (const rule of rules) {
    const ruleId = typeof rule.id === "string" && rule.id ? rule.id : undefined;
    try {
      for (const k of UNSUPPORTED_KEYS) if (rule[k] !== undefined) throw new Unsupported(k);
      if (rule.condition && !evalCondition(attributes, rule.condition)) continue;
      if ("force" in rule) {
        if (!forceRule(key, rule, attributes)) continue;
        return { value: rule.force, on: isOn(rule.force), source: "force", ...(ruleId ? { ruleId } : {}) };
      }
      if (!Array.isArray(rule.variations)) continue;
      const hit = experimentRule(key, rule, attributes);
      if (!hit) continue;
      const value = rule.variations[hit.variation];
      return { value, on: isOn(value), source: "experiment", ...(ruleId ? { ruleId } : {}), experimentKey: String(rule.key ?? key), variationId: hit.variation, inExperiment: true };
    } catch (e) {
      if (!(e instanceof Unsupported)) throw e;
      return { value: fallback ?? null, on: isOn(fallback), source: "unsupported", ...(ruleId ? { ruleId } : {}) };
    }
  }
  const value = feature.defaultValue ?? null;
  return { value, on: isOn(value), source: "defaultValue" };
}
