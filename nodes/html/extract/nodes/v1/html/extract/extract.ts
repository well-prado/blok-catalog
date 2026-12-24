// html/extract@1: values out of HTML by CSS selector. Pure: no connection, no effect, nothing in the HTML runs.
import { load } from "cheerio";

type Field = { selector: string; attribute?: string; html?: boolean; all?: boolean };
type Input = { html: string; each?: string; fields: Record<string, Field> };
type Value = string | null | (string | null)[];

export default async function execute(input: Input): Promise<{ records: Record<string, Value>[] }> {
  const $ = load(input.html);
  const find = (within: any, selector: string): any => {
    try {
      return selector ? within.find(selector) : within;
    } catch {
      throw Object.assign(new Error(`"${selector}" is not a CSS selector`), { code: "invalid_input" });
    }
  };
  const read = (element: any, { attribute, html }: Field): string | null => {
    if (attribute) return element.attr(attribute) ?? null;
    return html ? element.html() : element.text().replace(/\s+/g, " ").trim();
  };
  const record = (within: any) =>
    Object.fromEntries(
      Object.entries(input.fields).map(([name, field]): [string, Value] => {
        const hits = find(within, field.selector).toArray().map((e: any) => read($(e), field));
        return [name, field.all ? hits : (hits[0] ?? null)];
      }),
    );
  const root = $.root();
  return { records: input.each ? find(root, input.each).toArray().map((e: any) => record($(e))) : [record(root)] };
}
