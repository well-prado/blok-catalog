// azure-keyvault/decrypt@1: decrypts what encrypt@1 produced (POST {vaultUrl}/keys/{key}/{version}/decrypt). Pass the
// keyVersion encrypt answered: after a key rotation the newest version cannot decrypt the old ciphertext. The plaintext
// is in the step's output, so it goes into the run's journal: see the README.
import { type Ctx, BASE64, checkKey, connection, fail, fromUrl, toUrl, vault, versionOf } from "../lib/keyvault.ts";

type Input = { key: string; version?: string; algorithm?: "RSA-OAEP-256" | "RSA-OAEP" | "RSA1_5"; ciphertextBase64: string };
type Output = { kid: string; keyVersion: string | null; algorithm: string; value: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  connection(ctx);
  const path = checkKey(input);
  if (!input.ciphertextBase64 || !BASE64.test(input.ciphertextBase64)) throw fail("invalid_input", "ciphertextBase64 is not standard base64");
  const algorithm = input.algorithm ?? "RSA-OAEP-256";
  const r = await vault(ctx, "POST", `${path}/decrypt`, { alg: algorithm, value: toUrl(input.ciphertextBase64) });
  if (typeof r?.value !== "string") throw fail("provider_rejected", "Azure Key Vault answered without a plaintext");
  return { kid: String(r.kid ?? ""), keyVersion: versionOf(r.kid), algorithm, value: fromUrl(r.value) };
}
