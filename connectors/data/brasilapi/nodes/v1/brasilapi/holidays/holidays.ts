// brasilapi/holidays@1: Brazil's national holidays of a year, GET /api/feriados/v1/{year}.
// BrasilAPI answers a year it does not cover with 404; the node checks the range first, so a 404 left means the same.
import { type Ctx, fail, get, text } from "../lib/client";

type Holiday = { date: string; name: string; type: string };

export default async function execute(input: { year: number }, ctx: Ctx): Promise<{ year: number; holidays: Holiday[] }> {
  const year = input.year;
  if (!Number.isInteger(year) || year < 1900 || year > 2199) throw fail("invalid_input", "year must be a whole number from 1900 to 2199");
  let body: any;
  try {
    body = await get(ctx, `/api/feriados/v1/${year}`);
  } catch (e: any) {
    if (e?.code === "not_found") throw fail("invalid_input", e.message);
    throw e;
  }
  if (!Array.isArray(body)) throw fail("upstream_unavailable", "BrasilAPI answered the holidays with something else than a list");
  const holidays = body
    .filter((h: any) => typeof h?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(h.date) && text(h?.name))
    .map((h: any) => ({ date: h.date, name: text(h.name)!, type: text(h.type) ?? "national" }));
  return { year, holidays };
}
