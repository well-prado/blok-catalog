// aws-kms/decrypt@1: decrypts a ciphertext KMS made (TrentService.Decrypt). The plaintext is the output's `value`, so it
// goes into the run's journal: see the README. Changes nothing in KMS, so a retry is safe.
import { type Ctx, BASE64, call, check, connection, fail } from "../lib/kms.ts";

type Input = { ciphertextBase64: string; keyId?: string; encryptionContext?: Record<string, string>; algorithm?: string };
type Output = { value: string; keyId: string; algorithm: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  connection(ctx);
  check(input);
  if (!input.ciphertextBase64 || !BASE64.test(input.ciphertextBase64)) throw fail("invalid_input", "ciphertextBase64 is not standard base64");
  const r = await call(ctx, "Decrypt", {
    CiphertextBlob: input.ciphertextBase64,
    ...(input.keyId ? { KeyId: input.keyId } : {}),
    ...(input.encryptionContext ? { EncryptionContext: input.encryptionContext } : {}),
    ...(input.algorithm ? { EncryptionAlgorithm: input.algorithm } : {}),
  });
  if (typeof r?.Plaintext !== "string") throw fail("provider_rejected", "AWS KMS answered without a Plaintext");
  return { value: r.Plaintext, keyId: String(r.KeyId ?? input.keyId ?? ""), algorithm: String(r.EncryptionAlgorithm ?? input.algorithm ?? "SYMMETRIC_DEFAULT") };
}
