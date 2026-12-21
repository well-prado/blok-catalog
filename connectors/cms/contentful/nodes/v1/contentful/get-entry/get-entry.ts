// contentful/get-entry@1: reads one entry by id from Contentful's Content Delivery API, with the entries and assets it
// links to. It asks the collection endpoint for sys.id (GET .../entries?sys.id={id}), since the single-entry endpoint
// answers no includes; none found is not_found.
import { contentful, fail, type Ctx } from "../lib/client.ts";

type Input = { entryId: string; locale?: string; include?: number };

export default async function execute(input: Input, ctx: Ctx) {
  const entries = contentful(ctx);
  const id = String(input.entryId ?? "").trim();
  if (!/^[a-z0-9_.-]+$/i.test(id)) throw fail("invalid_input", "entryId must be a Contentful entry id");
  const params = new URLSearchParams({ "sys.id": id, limit: "1", include: String(input.include ?? 2) });
  if (input.locale) params.set("locale", input.locale);
  const page = await entries(params);
  const entry = page.items[0];
  if (!entry) throw fail("not_found", `NotFound: no entry ${id} in this space and environment`);
  return { entry, includes: page.includes ?? { entries: [], assets: [] } };
}
