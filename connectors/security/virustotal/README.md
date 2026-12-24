# virustotal

Ask VirusTotal's 70 engines about a file, an address, a domain or an IP: read what is known, or have it scanned.

| Node | What it does | Effects |
|---|---|---|
| `virustotal/scan-url@1` | Has an address scanned; get-analysis answers the engines' verdicts. The address becomes public. `{url}` → `{analysisId}` | `virustotal.scan` |
| `virustotal/scan-file@1` | Uploads a file of up to 32 MB to be scanned; get-analysis answers the verdicts. The file becomes public. `{filename, contentBase64, password?}` → `{analysisId, sha256}` | `virustotal.scan` |
| `virustotal/get-analysis@1` | Reads a scan: how it goes, and the verdicts so far. `{analysisId}` → `{state, stats, flagged}` | none |
| `virustotal/get-url-report@1` | Reads what is known of an address; not_found when nobody asked for it yet. `{url}` → `{stats, flagged, reputation, analyzedAt, finalUrl, title}` | none |
| `virustotal/get-file-report@1` | Reads what is known of a file by its hash, without sending it; not_found when VirusTotal never saw it. `{hash}` → `{stats, flagged, reputation, analyzedAt, name, type, size}` | none |
| `virustotal/get-domain-report@1` | Reads what is known of a domain. `{domain}` → `{stats, flagged, reputation, analyzedAt, registrar, createdAt}` | none |
| `virustotal/get-ip-report@1` | Reads what is known of an IP address. `{ip}` → `{stats, flagged, reputation, analyzedAt, country, network}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in VirusTotal's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`virustotal`, provider `virustotal`:

- `apiKey`: Your API key (secret), from your VirusTotal profile.
- `apiBase`: Optional. Default https://www.virustotal.com/api/v3; the tests point it at the fake.

```bash
blokctl connection add virustotal --name virustotal --field apiKey=<apiKey>
```

**What you send becomes public**: VirusTotal shares files and addresses with its community and partners. Never scan a customer's document or an
address with a token in it; get-file-report with a file's hash tells what is known without sending the file.

A free key allows 4 calls a minute and 500 a day, and not in a commercial product.

## Steps

```json
{ "name": "scanUrl", "node": "virustotal/scan-url@1", "inputs": { "url": "https://example.com/a?b=1" }, "connect": { "virustotal": "virustotal" } }
```

```json
{ "name": "scanFile", "node": "virustotal/scan-file@1", "inputs": { "filename": "a.txt", "contentBase64": "b2s=" }, "connect": { "virustotal": "virustotal" } }
```

```json
{ "name": "getAnalysis", "node": "virustotal/get-analysis@1", "inputs": { "analysisId": "u-abc-1" }, "connect": { "virustotal": "virustotal" } }
```

```json
{ "name": "getUrlReport", "node": "virustotal/get-url-report@1", "inputs": { "url": "https://example.com/a" }, "connect": { "virustotal": "virustotal" } }
```

```json
{ "name": "getFileReport", "node": "virustotal/get-file-report@1", "inputs": { "hash": "d41d8cd98f00b204e9800998ecf8427e" }, "connect": { "virustotal": "virustotal" } }
```

```json
{ "name": "getDomainReport", "node": "virustotal/get-domain-report@1", "inputs": { "domain": "example.com" }, "connect": { "virustotal": "virustotal" } }
```

```json
{ "name": "getIpReport", "node": "virustotal/get-ip-report@1", "inputs": { "ip": "192.0.2.1" }, "connect": { "virustotal": "virustotal" } }
```

## Use it

`examples/virustotal-scan-url.json` is ejected as `workflows/v1/virustotal-scan-url/virustotal-scan-url.json`: `POST /virustotal/scan-url` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.virustotal.com/reference/overview) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
