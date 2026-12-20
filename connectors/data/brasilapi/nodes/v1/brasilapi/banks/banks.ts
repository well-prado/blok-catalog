// brasilapi/banks@1: the banks and payment institutions in Brazil's payment system, GET /api/banks/v1.
import { type Ctx, fail, get, text } from "../lib/client";

type Bank = { code: number | null; ispb: string; name: string; fullName: string | null };

export default async function execute(_input: Record<string, never>, ctx: Ctx): Promise<{ banks: Bank[] }> {
  const body = await get(ctx, "/api/banks/v1");
  if (!Array.isArray(body)) throw fail("upstream_unavailable", "BrasilAPI answered the bank list with something else than a list");
  const banks = body
    .filter((b: any) => text(b?.ispb) && text(b?.name))
    .map((b: any) => ({
      code: Number.isInteger(b.code) ? b.code : null,
      ispb: text(b.ispb)!,
      name: text(b.name)!,
      fullName: text(b.fullName),
    }));
  return { banks };
}
