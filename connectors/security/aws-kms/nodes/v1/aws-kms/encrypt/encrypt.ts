// aws-kms/encrypt@1: encrypts up to 4 KB with a KMS key (TrentService.Encrypt). For more, encrypt a data key with it and
// the data with that key (envelope encryption). Changes nothing in KMS, so a retry is safe.
import { type Ctx, BASE64, call, check, connection, fail } from "../lib/kms.ts";

type Input = { keyId: string; plaintextBase64: string; encryptionContext?: Record<string, string>; algorithm?: string };
type Output = { ciphertextBase64: string; keyId: string; algorithm: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  connection(ctx);
  check(input);
  if (!input.plaintextBase64 || !BASE64.test(input.plaintextBase64)) throw fail("invalid_input", "plaintextBase64 is not standard base64");
  if (Buffer.from(input.plaintextBase64, "base64").length > 4096) throw fail("invalid_input", "KMS encrypts at most 4096 bytes: encrypt a data key instead");
  const r = await call(ctx, "Encrypt", {
    KeyId: input.keyId,
    Plaintext: input.plaintextBase64,
    ...(input.encryptionContext ? { EncryptionContext: input.encryptionContext } : {}),
    ...(input.algorithm ? { EncryptionAlgorithm: input.algorithm } : {}),
  });
  if (typeof r?.CiphertextBlob !== "string") throw fail("provider_rejected", "AWS KMS answered without a CiphertextBlob");
  return { ciphertextBase64: r.CiphertextBlob, keyId: String(r.KeyId ?? input.keyId), algorithm: String(r.EncryptionAlgorithm ?? input.algorithm ?? "SYMMETRIC_DEFAULT") };
}
