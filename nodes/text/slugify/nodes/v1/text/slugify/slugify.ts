// text/slugify@1: a title as a URL slug. Pure: no connection, no effect, safe to share across requests.
type Input = { text: string; separator?: "-" | "_"; maxLength?: number };

export default async function execute(input: Input): Promise<{ slug: string }> {
  const sep = input.separator ?? "-";
  const words = input.text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ß/g, "ss")
    .replace(/[æÆ]/g, "ae")
    .replace(/[øØ]/g, "o")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  let slug = words.join(sep);
  if (input.maxLength && slug.length > input.maxLength) {
    const cut = slug.slice(0, input.maxLength);
    const at = cut.lastIndexOf(sep);
    slug = at > 0 ? cut.slice(0, at) : cut;
  }
  if (!slug) {
    const error = new Error("Nothing in the text can make a slug.") as Error & { code: string };
    error.code = "empty_slug";
    throw error;
  }
  return { slug };
}
