// A fake AWS KMS JSON API (TrentService.Encrypt and Decrypt) on the shared fake-http kit, for this connector's tests.
// It checks each request like KMS does: the Authorization header's SigV4 format, the access key, the session token,
// and the signature itself, recomputed from the signed headers and the body (a wrong secret key answers
// InvalidSignatureException). Errors are KMS's {__type, message}. Run alone: bun fake/server.ts
import { createHash, createHmac } from "node:crypto";
import { startFakeHttp } from "../../../../kit/fake-http";
import { canonicalRequest, signingKey } from "../nodes/v1/aws-kms/lib/sigv4";

export const FAKE_ACCESS_KEY = "AKIDEXAMPLE";
export const FAKE_SECRET_KEY = "fake/secret+access+key+for+the+kms+fake";
export const FAKE_SESSION = "fake-session-token";
export const REGION = "us-east-1";
export const KEY_ARN = "arn:aws:kms:us-east-1:111122223333:key/1234abcd-12ab-34cd-56ef-1234567890ab";
export const AUTH = /^AWS4-HMAC-SHA256 Credential=([^/]+)\/(\d{8})\/([a-z0-9-]+)\/kms\/aws4_request, SignedHeaders=([a-z0-9;-]+), Signature=([0-9a-f]{64})$/;

const err = (status: number, type: string, message: string) =>
  Response.json({ __type: type, message }, { status, headers: { "content-type": "application/x-amz-json-1.1" } });

const KEYS: Record<string, string> = { "alias/app-data": KEY_ARN, [KEY_ARN]: KEY_ARN, "1234abcd-12ab-34cd-56ef-1234567890ab": KEY_ARN };

export function startFakeKms() {
  const fake = startFakeHttp((req) => {
    const auth = req.headers.get("authorization") ?? "";
    const m = AUTH.exec(auth);
    if (!m) return err(400, "IncompleteSignatureException", "Authorization header requires 'Credential', 'Signature' and 'SignedHeaders'.");
    const [, accessKey, date, region, signed, signature] = m;
    if (accessKey !== FAKE_ACCESS_KEY) return err(400, "UnrecognizedClientException", "The security token included in the request is invalid.");
    const stamp = req.headers.get("x-amz-date") ?? "";
    if (!stamp.startsWith(date!) || region !== REGION) return err(400, "InvalidSignatureException", "Credential should be scoped to a valid region and date.");
    const token = req.headers.get("x-amz-security-token");
    if (token !== null && token !== FAKE_SESSION) return err(400, "UnrecognizedClientException", "The security token included in the request is invalid.");
    const names = signed!.split(";");
    for (const need of ["host", "x-amz-date", "x-amz-target", "content-type"]) if (!names.includes(need)) return err(400, "InvalidSignatureException", `${need} must be signed.`);
    if (token !== null && !names.includes("x-amz-security-token")) return err(400, "InvalidSignatureException", "x-amz-security-token must be signed.");
    const raw = req.body === null ? "" : typeof req.body === "string" ? req.body : JSON.stringify(req.body);
    const { text } = canonicalRequest({ method: req.method, url: `http://${req.headers.get("host")}${req.path}`, headers: Object.fromEntries(names.map((n) => [n, req.headers.get(n) ?? ""])), body: raw });
    const toSign = ["AWS4-HMAC-SHA256", stamp, `${date}/${region}/kms/aws4_request`, createHash("sha256").update(text).digest("hex")].join("\n");
    const want = createHmac("sha256", signingKey(FAKE_SECRET_KEY, date!, region!, "kms")).update(toSign).digest("hex");
    if (want !== signature) return err(400, "InvalidSignatureException", "The request signature we calculated does not match the signature you provided. Check your AWS Secret Access Key and signing method.");

    if (req.method !== "POST" || req.path !== "/" || req.headers.get("content-type") !== "application/x-amz-json-1.1")
      return err(400, "SerializationException", "Start of structure or map found where not expected.");
    const b = req.body ?? {};
    const target = req.headers.get("x-amz-target");
    if (target === "TrentService.Encrypt") {
      if (b.KeyId === "alias/disabled") return err(400, "DisabledException", `${KEY_ARN.replace("1234abcd", "disabled")} is disabled.`);
      const arn = KEYS[b.KeyId];
      if (!arn) return err(400, "NotFoundException", `Alias arn:aws:kms:us-east-1:111122223333:${b.KeyId} is not found.`);
      if (typeof b.Plaintext !== "string") return err(400, "ValidationException", "1 validation error detected: Value null at 'plaintext' failed to satisfy constraint: Member must not be null");
      const alg = b.EncryptionAlgorithm ?? "SYMMETRIC_DEFAULT";
      const blob = Buffer.from(JSON.stringify({ k: arn, c: b.EncryptionContext ?? {}, a: alg, p: b.Plaintext })).toString("base64");
      return Response.json({ CiphertextBlob: blob, KeyId: arn, EncryptionAlgorithm: alg });
    }
    if (target === "TrentService.Decrypt") {
      let blob: any;
      try {
        blob = JSON.parse(Buffer.from(String(b.CiphertextBlob ?? ""), "base64").toString());
      } catch {}
      if (!blob?.k) return err(400, "InvalidCiphertextException", "");
      if (b.KeyId && KEYS[b.KeyId] !== blob.k) return err(400, "IncorrectKeyException", "The key ID in the request does not identify a CMK that can perform this operation.");
      if (JSON.stringify(b.EncryptionContext ?? {}) !== JSON.stringify(blob.c)) return err(400, "InvalidCiphertextException", "");
      return Response.json({ Plaintext: blob.p, KeyId: blob.k, EncryptionAlgorithm: blob.a });
    }
    return err(400, "UnknownOperationException", "");
  });
  return fake;
}

if (import.meta.main) {
  const fake = startFakeKms();
  console.log(`fake AWS KMS on ${fake.url}  (accessKeyId ${FAKE_ACCESS_KEY}, secretAccessKey ${FAKE_SECRET_KEY}, region ${REGION}; key alias/app-data)`);
}
