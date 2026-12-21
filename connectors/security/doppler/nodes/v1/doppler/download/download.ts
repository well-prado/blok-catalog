// doppler/download@1: reads every secret of the token's config at once (GET /v3/configs/config/secrets/download
// ?format=json) as {NAME: value}, without Doppler's own DOPPLER_PROJECT/CONFIG/ENVIRONMENT unless asked, optionally only
// the names given (the ones the config lacks listed in missing). The values are secrets: list "secrets" in blok.json
// "redact" (see the README).
import { doppler, fail, NAME, scope, type Ctx } from "../lib/client.ts";

type Input = { names?: string[]; includeDopplerVars?: boolean; project?: string; config?: string };

const DOPPLER_VARS = new Set(["DOPPLER_PROJECT", "DOPPLER_CONFIG", "DOPPLER_ENVIRONMENT"]);

export default async function execute(input: Input, ctx: Ctx) {
  const get = doppler(ctx);
  for (const n of input.names ?? []) if (!NAME.test(String(n))) throw fail("invalid_input", "each name must be a secret name (letters, digits and _)");
  const body = await get("/configs/config/secrets/download", { format: "json", ...scope(input) });
  const all = Object.entries(body as Record<string, unknown>).filter(
    ([k, v]) => typeof v === "string" && (input.includeDopplerVars || !DOPPLER_VARS.has(k)),
  ) as [string, string][];
  const wanted = input.names?.length ? new Set(input.names) : null;
  const secrets = Object.fromEntries(wanted ? all.filter(([k]) => wanted.has(k)) : all);
  const out: { secrets: Record<string, string>; count: number; missing?: string[] } = { secrets, count: Object.keys(secrets).length };
  if (wanted) {
    const missing = [...wanted].filter((n) => !(n in secrets));
    if (missing.length) out.missing = missing;
  }
  return out;
}
