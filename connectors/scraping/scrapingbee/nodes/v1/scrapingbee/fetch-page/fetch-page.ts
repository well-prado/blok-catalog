// scrapingbee/fetch-page@1: Opens a page and answers its Markdown or HTML, or the data its rules or a question ask
// for.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  url: string;
  format?: "markdown" | "text" | "html";
  extractRules?: Record<string, unknown>;
  question?: string;
  renderJs?: boolean;
  premiumProxy?: boolean;
  country?: string;
  waitFor?: string;
  waitMs?: number;
};
type Output = { status: number; url: string; content: string; data: unknown; credits: number };

// Extracted data comes as an object, or as its JSON text.
const parsed = (body: unknown) => {
  try {
    return typeof body === "string" ? JSON.parse(body) : body;
  } catch {
    return body;
  }
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (input.extractRules && input.question) throw fail("invalid_input", "give extractRules or question, not both");
  const asked = Boolean(input.extractRules || input.question);
  const format = input.format ?? "markdown";
  const { data } = await call(ctx, "GET", "/", {
    query: {
      url: input.url, json_response: true, render_js: input.renderJs ?? true, premium_proxy: input.premiumProxy, country_code: input.country,
      wait_for: input.waitFor, wait: input.waitMs, return_page_markdown: !asked && format === "markdown" ? true : undefined,
      return_page_text: !asked && format === "text" ? true : undefined, ai_query: input.question,
      extract_rules: input.extractRules && JSON.stringify(input.extractRules),
    },
  });
  const content = typeof data.body === "string" ? data.body : JSON.stringify(data.body ?? "");
  return {
    status: data["initial-status-code"] ?? 200, url: data["resolved-url"] ?? input.url, credits: data.cost ?? 0,
    content: asked ? "" : content, data: asked ? parsed(data.body) : null,
  };
}
