// azure-keyvault/get-secret@1: reads a secret's value (GET {vaultUrl}/secrets/{name}/{version?}?api-version=7.4).
// The value is in the step's output, so it goes into the run's journal: see the README. Reads only.
import { type Ctx, NAME, VERSION, connection, fail, vault, versionOf } from "../lib/keyvault.ts";

type Input = { name: string; version?: string };
type Output = { value: string; id: string; version: string | null; contentType: string | null; enabled: boolean | null; updated: string | null; expires: string | null };

const iso = (s: unknown) => (typeof s === "number" ? new Date(s * 1000).toISOString() : null);

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  connection(ctx);
  if (!NAME.test(input.name)) throw fail("invalid_input", `"${input.name}" is not a Key Vault secret name (letters, digits and -)`);
  if (input.version !== undefined && !VERSION.test(input.version)) throw fail("invalid_input", `"${input.version}" is not a secret version`);
  const s = await vault(ctx, "GET", `/secrets/${input.name}${input.version ? `/${input.version}` : ""}`);
  if (typeof s?.value !== "string") throw fail("provider_rejected", "Azure Key Vault answered without a value");
  return {
    value: s.value,
    id: String(s.id ?? ""),
    version: versionOf(s.id),
    contentType: typeof s.contentType === "string" ? s.contentType : null,
    enabled: typeof s.attributes?.enabled === "boolean" ? s.attributes.enabled : null,
    updated: iso(s.attributes?.updated),
    expires: iso(s.attributes?.exp),
  };
}
