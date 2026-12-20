# azure-keyvault

Reads secrets and encrypts or decrypts with RSA keys in Azure Key Vault (data plane, `api-version=7.4`), signed in as
a service principal by client credentials.

| Node | What it does | Effects |
|---|---|---|
| `azure-keyvault/get-secret@1` | `GET {vaultUrl}/secrets/{name}/{version?}`: `{name, version?}` → `{value, id, version, contentType, enabled, updated, expires}` | `azure-keyvault.read` |
| `azure-keyvault/encrypt@1` | `POST {vaultUrl}/keys/{key}/{version?}/encrypt`: `{key, version?, algorithm?, plaintextBase64}` → `{kid, keyVersion, algorithm, ciphertextBase64}` | `azure-keyvault.read` |
| `azure-keyvault/decrypt@1` | `POST {vaultUrl}/keys/{key}/{version}/decrypt`: `{key, version?, algorithm?, ciphertextBase64}` → `{kid, keyVersion, algorithm, value}` (`value` is the plaintext, base64) | `azure-keyvault.read` |

`algorithm` is `RSA-OAEP-256` (the default), `RSA-OAEP` or `RSA1_5`. The catalog's binary fields are standard base64;
the nodes convert to and from Key Vault's base64url. RSA encrypts little (190 bytes with a 2048-bit key and
RSA-OAEP-256), so encrypt a data key with it and the data with that key (envelope encryption). Keep `keyVersion` beside
the ciphertext and pass it to `decrypt`: after a key rotation the newest version cannot decrypt the old ciphertext.
`decrypt` is not in the plan's list for CAT-28; it is here because envelope encryption needs both halves.

Errors, the catalog's common codes: `invalid_input` (a name, version or base64 the node refuses before sending, or
Key Vault's 400 `BadParameter`, e.g. a ciphertext the key cannot decrypt), `unauthorized` (Entra ID refused the client
credentials, or the vault refused a fresh token), `forbidden` (403: no access policy or RBAC role, a disabled secret, a
key operation the key does not allow), `not_found` (404 `SecretNotFound`, `KeyNotFound`), `provider_rejected` (any
other 4xx, or an answer without a value), `rate_limited` (429, with `Retry-After`), `upstream_unavailable` (a 5xx, a
refused or dropped connection), `timeout` (no answer in 15 s). None of them changes anything, so `timeout` is
retryable too.

## The value goes into the run's journal

`get-secret`'s `value` and `decrypt`'s `value` are step outputs like any other: BLOK journals them with the run (to
replay it after a crash) until the run ends. BLOK's log redaction already hides keys named like `secret`, `password`
or `token` in logs and in the Studio run API, but not `value`: add it to `blok.json` (`"redact": ["value"]`) when a
workflow reads secrets, and pass the value straight to the step that needs it rather than into the route's `result`.
Prefer connections (`blokctl connection add`) for the app's own credentials; this node is for secrets the app must
read at run time (a tenant's API key, a rotated password).

## Connection

`keyvault`, provider `azure-keyvault`: a service principal with `get` on secrets and `encrypt`/`decrypt` on keys
(access policy), or the Key Vault Secrets User and Key Vault Crypto User roles (RBAC).

- `tenantId`, `clientId`, `clientSecret`: the service principal. The nodes get a token from
  `POST {authBase}/{tenantId}/oauth2/v2.0/token` (`grant_type=client_credentials`,
  `scope=https://vault.azure.net/.default`) and keep it in memory, per credential, until a minute before it expires;
  a vault 401 drops it and gets one fresh token. The secret and the token never appear in an error.
- `vaultUrl`: `https://<name>.vault.azure.net`.
- `authBase` (optional): default `https://login.microsoftonline.com`; `apiBase` (optional) overrides `vaultUrl`. The
  tests point both at the fake.

```bash
blokctl connection add azure-keyvault --name keyvault --field tenantId=<tenant> --field clientId=<app id> \
  --field clientSecret=<secret> --field vaultUrl=https://acme-prod.vault.azure.net
```

## Use it

`examples/keyvault-protect.json` is ejected as `workflows/v1/keyvault-protect/keyvault-protect.json`: `POST
/security/keyvault/protect` for a signed-in caller, rate limited, every error code given a status; it encrypts the
body's `plaintextBase64` and answers the ciphertext with its key version. `examples/keyvault-reveal.json` (`POST
/security/keyvault/reveal`) decrypts it with that version.

## Fake and tests

`fake/server.ts` is the Entra ID token endpoint and the Key Vault secrets get and keys encrypt/decrypt on
`kit/fake-http.ts`, in their documented shapes: a wrong secret answers 401 `invalid_client`, an unknown tenant 400,
an unknown secret or key 404, a disabled secret or a sign-only key 403, a revoked token 401; a test scripts 429, 5xx
or a dropped connection. Each node also carries `<name>.test.json` for `blokctl test` (cases that need no network).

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
    "node": "azure-keyvault/encrypt@1",
    "inputs": {
      "key": "data-key",
      "plaintextBase64": "${request.body.plaintextBase64}"
    },
    "connect": {
      "keyvault": "keyvault"
    }
  },
  {
    "name": "reveal",
    "node": "azure-keyvault/decrypt@1",
    "inputs": {
      "key": "data-key",
      "version": "${request.body.keyVersion}",
      "ciphertextBase64": "${request.body.ciphertextBase64}"
    },
    "connect": {
      "keyvault": "keyvault"
    }
  }
]
```

## Changelog

### 0.1.0 - 2026-12-20

- First release: `azure-keyvault/get-secret@1`, `azure-keyvault/encrypt@1` and `azure-keyvault/decrypt@1` (CAT-28).
