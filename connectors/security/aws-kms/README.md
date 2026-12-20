# aws-kms

Encrypts and decrypts with AWS KMS keys through the KMS JSON API, signed with Signature Version 4 written by hand on
`node:crypto` (`nodes/v1/aws-kms/lib/sigv4.ts`): no AWS SDK, no package.

| Node | What it does | Effects |
|---|---|---|
| `aws-kms/encrypt@1` | `TrentService.Encrypt`: `{keyId, plaintextBase64, encryptionContext?, algorithm?}` → `{ciphertextBase64, keyId, algorithm}` | `aws-kms.read` |
| `aws-kms/decrypt@1` | `TrentService.Decrypt`: `{ciphertextBase64, keyId?, encryptionContext?, algorithm?}` → `{value, keyId, algorithm}` (`value` is the plaintext, base64) | `aws-kms.read` |

Each call is `POST https://kms.<region>.amazonaws.com/` with `Content-Type: application/x-amz-json-1.1`,
`X-Amz-Target: TrentService.<Operation>`, `X-Amz-Date`, `X-Amz-Security-Token` with a session token, and
`Authorization: AWS4-HMAC-SHA256 Credential=<key id>/<date>/<region>/kms/aws4_request, SignedHeaders=…, Signature=…`.
KMS encrypts at most 4 KB: for more, encrypt a data key with it and the data with that key (envelope encryption).
`encryptionContext` binds non-secret pairs (a tenant id) to the ciphertext: decrypt must give the same ones.

Errors, the catalog's common codes, from KMS's `__type`: `invalid_input` (an input the node refuses before sending,
`ValidationException`, `InvalidCiphertextException` (a wrong context too), `IncorrectKeyException`,
`InvalidKeyUsageException`), `unauthorized` (`UnrecognizedClientException`, `InvalidSignatureException`,
`ExpiredTokenException`: wrong or expired credentials), `forbidden` (`AccessDeniedException`: no `kms:Encrypt` or
`kms:Decrypt`), `not_found` (`NotFoundException`), `provider_rejected` (`DisabledException`,
`KMSInvalidStateException`: a disabled key or one pending deletion, any other 4xx), `rate_limited`
(`ThrottlingException`), `upstream_unavailable` (`KMSInternalException`, `KeyUnavailableException`,
`DependencyTimeoutException`, a 5xx, a refused or dropped connection), `timeout` (no answer in 15 s). Neither node
changes anything, so `timeout` is retryable too.

## The plaintext goes into the run's journal

`decrypt`'s `value` is a step output like any other: BLOK journals it with the run until the run ends. BLOK's log
redaction already hides keys named like `secret`, `password` or `token` in logs and the Studio run API, but not
`value`: add it to `blok.json` (`"redact": ["value"]`), and pass it straight to the step that needs it rather than into
the route's `result`.

## Connection

`kms`, provider `aws`: an IAM identity allowed `kms:Encrypt` and/or `kms:Decrypt` on the key.

- `accessKeyId`, `secretAccessKey`: the secret key only signs; it is never sent, and no error carries it or the
  signature.
- `sessionToken` (optional): for temporary credentials (STS, an assumed role).
- `region`: the key's region.
- `apiBase` (optional): default `https://kms.<region>.amazonaws.com`; a VPC endpoint, or the fake in the tests.

```bash
blokctl connection add aws --name kms --field accessKeyId=<key id> --field secretAccessKey=<secret> --field region=us-east-1
```

## Use it

`examples/kms-protect.json` is ejected as `workflows/v1/kms-protect/kms-protect.json`: `POST /security/kms/protect`
for a signed-in caller, rate limited, every error code given a status; it encrypts the body's `plaintextBase64` with
`alias/app-data`, its encryption context naming the caller. `examples/kms-reveal.json` (`POST
/security/kms/reveal`) decrypts it again for the same caller only.

## Fake and tests

`tests/sigv4.test.ts` checks the signer against AWS's published examples: the `get-vanilla` and `post-vanilla` cases
of the SigV4 test suite, and the IAM `ListUsers` example and derived signing key of the "Create a signed AWS API
request" guide. `fake/server.ts` is the KMS JSON API's Encrypt and Decrypt on `kit/fake-http.ts`; it checks the
`Authorization` header's format, the access key, the session token and the signature itself (recomputed from the
signed headers and body), and answers KMS's `{__type, message}` errors: a wrong secret `InvalidSignatureException`, an
unknown alias `NotFoundException`, a wrong context `InvalidCiphertextException`. A test scripts throttling, 5xx or a
dropped connection. Each node also carries `<name>.test.json` for `blokctl test` (cases that need no network).

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and the credentials it takes
```

## Example steps

One step per node, as the `examples/` workflows use them:

```json
[
  {
    "name": "protect",
    "node": "aws-kms/encrypt@1",
    "inputs": {
      "keyId": "alias/app-data",
      "plaintextBase64": "${request.body.plaintextBase64}",
      "encryptionContext": {
        "subject": "${auth.subject}"
      }
    },
    "connect": {
      "kms": "kms"
    }
  },
  {
    "name": "reveal",
    "node": "aws-kms/decrypt@1",
    "inputs": {
      "ciphertextBase64": "${request.body.ciphertextBase64}",
      "encryptionContext": {
        "subject": "${auth.subject}"
      }
    },
    "connect": {
      "kms": "kms"
    }
  }
]
```

## Changelog

### 0.1.0 - 2026-12-20

- First release: `aws-kms/encrypt@1` and `aws-kms/decrypt@1`, on a hand-written SigV4 (CAT-28).
