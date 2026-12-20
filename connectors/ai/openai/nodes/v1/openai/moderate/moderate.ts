// openai/moderate@1: is a text or an image harmful? OpenAI Moderation (POST {apiBase}/moderations). Free on OpenAI;
// nothing changes outside the call. Category names are OpenAI's in camelCase (`hate/threatening` is
// `hateThreatening`), so a workflow reads `${mod.scores.selfHarm}`.
import { type Ctx, decodeBase64, fail, post } from "../lib/client.ts";

type Input = { text?: string; imageBase64?: string; imageContentType?: string; model?: string };
type Output = { flagged: boolean; categories: string[]; scores: Record<string, number> };

const TIMEOUT_MS = 60_000;
const IMAGE_TYPE = /^image\/(png|jpeg|gif|webp)$/;
export const CATEGORIES = [
  "harassment", "harassmentThreatening", "hate", "hateThreatening", "illicit", "illicitViolent", "selfHarm",
  "selfHarmInstructions", "selfHarmIntent", "sexual", "sexualMinors", "violence", "violenceGraphic",
];

// "self-harm/intent" -> "selfHarmIntent"
const camel = (name: string) => name.replace(/[-/]+([a-z])/g, (_, c: string) => c.toUpperCase());

function request(input: Input) {
  const hasText = typeof input.text === "string" && input.text.length > 0;
  if (!hasText && input.imageBase64 === undefined) throw fail("invalid_input", "give text, imageBase64 or both");
  if (input.imageBase64 === undefined) return input.text!;
  const type = input.imageContentType ?? "image/png";
  if (!IMAGE_TYPE.test(type)) throw fail("invalid_input", "imageContentType is image/png, image/jpeg, image/gif or image/webp");
  const bytes = decodeBase64(input.imageBase64, "imageBase64");
  return [
    ...(hasText ? [{ type: "text", text: input.text }] : []),
    { type: "image_url", image_url: { url: `data:${type};base64,${bytes.toString("base64")}` } },
  ];
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!ctx.connections?.openai?.apiKey) throw fail("unauthorized", "the openai connection has no apiKey field");
  const body = { model: input.model ?? "omni-moderation-latest", input: request(input) };
  const res = await post(ctx, "/moderations", body, TIMEOUT_MS);
  const results: any[] = Array.isArray(res.results) ? res.results : [];
  if (!results.length) throw fail("upstream_unavailable", "OpenAI answered without a result");
  // One result per input; with text and an image in one call there is one. Several are merged: the worst wins.
  const categories = new Set<string>();
  const scores: Record<string, number> = {};
  for (const r of results) {
    for (const [k, v] of Object.entries(r.categories ?? {})) if (v === true) categories.add(camel(k));
    for (const [k, v] of Object.entries(r.category_scores ?? {})) {
      const name = camel(k);
      if (CATEGORIES.includes(name) && typeof v === "number") scores[name] = Math.max(scores[name] ?? 0, v);
    }
  }
  return { flagged: results.some((r) => r.flagged === true), categories: [...categories], scores };
}
