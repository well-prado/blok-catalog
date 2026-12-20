// azure-keyvault/encrypt@1: encrypts a small payload with a Key Vault RSA key (POST {vaultUrl}/keys/{key}/{version?}/encrypt,
// RSA-OAEP-256 by default). For data larger than the key allows, encrypt a data key and the data with it (envelope
// encryption). Changes nothing in the vault.
import { type Ctx, BASE64, checkKey, connection, fail, fromUrl, toUrl, vault, versionOf } from "../lib/keyvault.ts";

type Input = { key: string; version?: string; algorithm?: "RSA-OAEP-256" | "RSA-OAEP" | "RSA1_5"; plaintextBase64: string };
type Output = { kid: string; keyVersion: string | null; algorithm: string; ciphertextBase64: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  connection(ctx);
  const path = checkKey(input);
  if (!input.plaintextBase64 || !BASE64.test(input.plaintextBase64)) throw fail("invalid_input", "plaintextBase64 is not standard base64");
  const algorithm = input.algorithm ?? "RSA-OAEP-256";
  const r = await vault(ctx, "POST", `${path}/encrypt`, { alg: algorithm, value: toUrl(input.plaintextBase64) });
  if (typeof r?.value !== "string") throw fail("provider_rejected", "Azure Key Vault answered without a ciphertext");
  return { kid: String(r.kid ?? ""), keyVersion: versionOf(r.kid), algorithm, ciphertextBase64: fromUrl(r.value) };
}
