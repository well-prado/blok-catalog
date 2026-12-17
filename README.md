# blok-catalog

The catalog of BLOK connectors: ready, tested nodes for outside services (Telegram, Slack, MongoDB, S3, OpenAI, …)
that an app receives as ejected code and an AI agent finds by searching `index.json`, and recipes: whole features
(a CRUD API, recurring billing) wired from those nodes and the core's. The generic pieces
(`db/query`, `http/request`, `data/map`, …) live in the BLOK core, not here.

```bash
bun run gate      # installs from the lockfiles, then every check below; red on any failure
bun run index     # regenerates index.json from the folders
bun test          # every test: the connectors', kit/'s and scripts/'
```

## Layout

```
connectors/<category>/<connector>/       one folder per connector; it owns every file in it
  connector.json                         name, version, category, description, keywords, nodes, connections, dependencies
  package.json                           its own packages (and bun.lock, when it has any)
  nodes/v1/<connector>/<node>/<node>.contract.json + <node>.ts    what is ejected into an app
  fake/                                  a Bun.serve fake of the service, on kit/fake-http.ts
  tests/                                 bun test against the fake
  examples/                              a workflow JSON that uses the node
  README.md
recipes/<recipe>/                        one folder per recipe; it owns every file in it
  recipe.json                            name, version, description, keywords, connectors, blocks, setup
  workflows/ queries/ migrations/ templates/   what is ejected into an app (a migration gets the app's next number)
  tests/                                 bun test of the recipe ejected into a fresh app, under blokctl dev
  README.md
kit/fake-http.ts                         the shared fake-server helper (free port, scripted answers, recorded requests)
kit/blok-app.ts                          a recipe's test app: blokctl init, add recipe, connections, check, dev
scripts/index.ts                         generates index.json; scripts/checks.ts the rules; scripts/gate.ts runs it all
index.json                               generated: never edit it by hand
```

There is no central list. A connector exists because its folder does: `scripts/index.ts`, `tsconfig.json`
(`include: ["connectors"]`) and `bun test` all find it there, and a connector with packages keeps its lockfile in
its own folder. Adding a connector folder and running `bun run index` changes no other file
(`scripts/checks.test.ts` proves it).

## Add a connector

1. Make `connectors/<category>/<name>/`; copy `communication/telegram` as a start.
2. Write the fake and the tests first and watch them fail; then the handler, until they pass.
3. `bun run index`, then `bun run gate`.
4. Copy the node and the example into a scratch app (`blokctl init`) and run `blokctl check`.

A handler is `export default async function execute(input, ctx)` (ADR 0019 in the BLOK repo). A business error is
thrown as an `Error` with `.code` set to one of the contract's `errors`. Secrets come only from
`ctx.connections.<handle>.<field>`, bound in the app with `blokctl connection add`. A connector that talks to a
service should take that service's base URL as an optional connection field, as Telegram's `apiBase` does: the tests
point it at the fake.

## Recipes

`blokctl add recipe <name>` ejects a recipe into an app, after the connectors and `@blok` blocks it names, and
prints its setup steps. `blokctl catalog search` finds recipes with the connectors.

| Recipe | What it is |
|---|---|
| `crud-api` | A JSON API over one table, each row owned by the signed-in user |
| `webhook-to-slack` | A signed webhook answered at once and posted to Slack from a queue |
| `signup-with-team` | Sign-up that creates the user and their first team in one transaction |
| `recurring-billing` | Monthly Pix or boleto subscriptions on Asaas: sweep, charge jobs, webhook |

A recipe holds no node code: when one needs a node, that node belongs in a connector or the core. Its tests need a
`blokctl` with `add recipe` (`BLOKCTL=<path>`, else the one on PATH) and skip without one.

## What "validated" means

A connector is in the catalog only when `bun run gate` passes with it:

- **Closed contract.** Every object in `output` sets `"additionalProperties": false`; `errors` lists every business
  error code it throws; `effects` lists what it changes outside its output; its id is its folder
  (`<connector>/<node>@<major>` at `nodes/v<major>/<connector>/<node>/`).
- **A fake.** `fake/` stands in for the service on `kit/fake-http.ts` and answers the way the real one is documented
  to, failures included. A test scripts what the fake cannot do by itself: a 429, a 5xx, a dropped connection.
- **Red before green.** Each behaviour the contract promises has a test that failed before the code made it pass.
  The gate's own rules are held to it too: `scripts/checks.test.ts` breaks each rule and sees only it go red.
- **An idempotency key on writes.** A node with an effect passes `ctx.stepKey` as the service's idempotency key.
  When the service takes none (Telegram), it acts only when `ctx.stepStarts` is 1 and otherwise answers a
  `maybe_sent`-style output its contract declares, so a replayed step never acts twice unseen.
- **Passing errors retried.** An error that means nothing was done (`*_unreachable`, `*_rate_limited`,
  `*_overloaded`) is listed in the contract's `retryable`, so a durable run tries the step again instead of failing.
- **Secrets only via connections.** No handler reads `process.env` or `Bun.env`; no file holds something that looks
  like a real key; no error message carries a token.
- **Its own files only.** A node imports only files under its connector's `nodes/` (it is ejected alone) and the
  packages in its `package.json`; its fake and tests may also import `kit/`. Never another connector's files.

The gate also fails on `tsc --noEmit` and on any test, and when `index.json` no longer matches the folders.

## The n8n rule

n8n's integration list is a demand signal only: it says which services people connect. Its Sustainable Use License
forbids copying its node code, so never copy, translate or paraphrase n8n source, and never read it to write a
connector. Write each connector from the service's own public API documentation.
