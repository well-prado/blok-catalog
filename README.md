# blok-catalog

The catalog of BLOK connectors: ready, tested nodes for outside services (Telegram, Slack, MongoDB, S3, OpenAI, …)
that an app receives as ejected code and an AI agent finds by searching `index.json`; single nodes, each tested and
self-contained, that any app adds one at a time; and recipes: whole features (a CRUD API, recurring billing) wired
from those nodes and the core's. `NODES.md` lists every node, one section each: what agents and the Brain read. The generic pieces
(`db/query`, `http/request`, `data/map`, …) live in the BLOK core, not here.

```bash
bun run gate      # installs from the lockfiles, then every check below; red on any failure
bun run index     # regenerates index.json and NODES.md from the folders
bun test          # every test: the connectors', kit/'s and scripts/'
```

Every node follows [STANDARD.md](STANDARD.md): the common error codes, `"implements"` of a family interface
(`interfaces/<family>/<verb>@<major>.json`), a `<node>.test.json` beside every contract, a README with an example step.
The gate's `standard` rule checks it.

## Layout

```
connectors/<category>/<connector>/       one folder per connector; it owns every file in it
  connector.json                         name, version, category, description, keywords, nodes, connections, dependencies, auth, test
  package.json                           its own packages (and bun.lock, when it has any)
  nodes/v1/<connector>/<node>/<node>.contract.json + <node>.ts + <node>.test.json   what is ejected into an app
  fake/                                  a Bun.serve fake of the service, on kit/fake-http.ts
  tests/                                 bun test against the fake
  examples/                              a workflow JSON that uses the node
  README.md
recipes/<recipe>/                        one folder per recipe; it owns every file in it
  recipe.json                            name, title (and titles by language), version, description, keywords, connectors, blocks, setup
  workflows/ queries/ migrations/ templates/   what is ejected into an app (a migration gets the app's next number)
  tests/                                 bun test of the recipe ejected into a fresh app, under blokctl dev
  README.md
nodes/<family>/<name>/                    one folder per single node, written by `blokctl node publish`
  node.json                              id, name, version, description, keywords, effects, errors, connections, dependencies, files
  README.md, CHANGELOG.md
  nodes/v<major>/<family>/<name>/        what `blokctl node add` ejects: contract, handler, <name>.test.json
interfaces/<family>/<verb>@<major>.json  a family interface (email/send@1) that provider nodes implement
live/                                    connectors against the real services in Docker: bun live/live.ts [service...]
kit/fake-http.ts                         the shared fake-server helper (free port, scripted answers, recorded requests)
kit/docker.ts                            starts a real server in Docker for a service that is not HTTP (MySQL, Kafka, SFTP)
kit/blok-app.ts                          a recipe's test app: blokctl init, add recipe, connections, check, dev
scripts/index.ts                         generates index.json; scripts/checks.ts the rules; scripts/gate.ts runs it all
index.json, NODES.md                     generated: never edit them by hand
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

## Single nodes

A node that is not tied to one outside service (a slug, a CPF check, a money split) is published on its own:

```bash
blokctl node publish text/slugify@1 --to ~/Projects/blok-catalog --keywords slug,url --message "What changed."
bun run gate                                   # in the catalog; then commit, tag text/slugify@1.0.0, open a PR
blokctl node search slug                       # in any app (--json for agents)
blokctl node add text/slugify@1                # ejects nodes/v1/text/slugify/, pinned in blok.lock under nodes
```

`node publish` refuses, with every reason, a node whose output is an open object, that declares no `errors` or
`effects`, has no `<name>.test.json` beside it, reads `process.env`, or imports from outside its folder. A new version
stays inside the id's major (`1.x.y` for `@1`); a breaking change is a new id (`@2`). `blokctl node add` also takes one
node of a connector (`slack/post-message@1`) with its `lib/` helpers and nothing else. `scripts/node-cases.test.ts`
runs each single node's `<name>.test.json` cases in `bun test`; cases that need the database or a connection run in
an app with `blokctl test`.

## Recipes

`blokctl add recipe <name>` ejects a recipe into an app, after the connectors and `@blok` blocks it names, and
prints its setup steps. `blokctl catalog search` finds recipes with the connectors.

| Recipe | What it is |
|---|---|
| `crud-api` | A JSON API over one table, each row owned by the signed-in user |
| `webhook-to-slack` | A signed webhook answered at once and posted to Slack from a queue |
| `signup-with-team` | Sign-up that creates the user and their first team in one transaction |
| `recurring-billing` | Monthly Pix or boleto subscriptions on Asaas: sweep, charge jobs, webhook |
| `ad-conversions` | Sales sent server-side to Meta CAPI, Google Ads, GA4 and TikTok, hashed, once per sale and platform |
| `booking` | Book a 30-minute Google Calendar slot once, with optional Meet and a confirmation e-mail |
| `contact-form` | Public contact form with captcha and rate limit, e-mailed to the team from a queue |
| `ai-agent` | An AI agent with memory, your workflows as tools and a person asked first (`@blok/agent`), behind a route |
| `mcp-tools` | The tools of an MCP server, for an agent of `@blok/agent` |
| `ai-steps` | Four AI steps any workflow calls: classify, extract, summarize, sentiment |
| `telegram-assistant` | An AI assistant on Telegram: text and voice messages, with memory and your workflows as tools |
| `whatsapp-assistant` | The same on WhatsApp's Cloud API, behind Meta's signed webhook |
| `slack-assistant` | The same on Slack: a mention answered in its thread, or a private chat |
| `approvals-slack` | A workflow asks people on Slack and waits: Approve and Refuse in a direct message, for `@blok/approvals` |
| `approvals-telegram` | The same on Telegram, behind the bot's webhook |
| `approvals-whatsapp` | The same on WhatsApp's Cloud API, with templates Meta approved |
| `gmail-triage` | New Gmail messages labeled by AI, with a draft for the ones that expect an answer; never sends |
| `news-digest` | RSS and Atom feeds read every hour, one e-mail a day with what matters in them |
| `article-writer` | A blog article and its cover written by AI, left in WordPress as a draft |
| `ai-video` | A video made by a model on fal, posted to TikTok, Instagram, YouTube and others through Blotato |
| `receipt-reader` | Photos of receipts read by AI, kept in cents and added to a Google Sheet |
| `typeform-to-slack` | New answers of a form posted to Slack, read on a schedule with a cursor |
| `instagram-comment-to-dm` | Comment the keyword on a post, get the link in a direct message |
| `csv-report` | CSV export built in a queue, stored in S3, with an expiring download link |
| `error-to-ticket` | App errors grouped by fingerprint into Plane work items, repeats as comments |
| `file-upload` | Direct-to-storage uploads with presigned URLs, checked before they are marked ready |
| `invoice-on-paid` | NFS-e issued with Focus NFe for each confirmed payment and e-mailed once |
| `login-with-code` | Passwordless sign-in by an e-mailed code, as an @blok/auth session |
| `login-with-google` | Sign in with Google (any OIDC provider) with PKCE, as an @blok/auth session |
| `outbound-webhooks` | Webhooks for your users: signed (Standard Webhooks), queued, retried with backoff |
| `pix-checkout` | Pix checkout on Asaas: one charge per order, QR code, webhook marks it paid once |
| `rag` | Questions answered from your own PDFs: chunk, embed, Qdrant, Claude, with sources |
| `schedules` | Schedules users create at run time, each with its cron and time zone, fired once also when a server dies |
| `signed-onboarding` | B2B onboarding: contract PDF, Clicksign signature, webhook activates the account |

A recipe holds no node code: when one needs a node, that node belongs in a connector or the core. Its tests need a
`blokctl` with `add recipe` (`BLOKCTL=<path>`, else the one on PATH, else `../blok/target/release/blokctl`); `bun run gate` is red when it finds none, unless `GATE_SKIP_RECIPES=1`.

## What "validated" means

A connector is in the catalog only when `bun run gate` passes with it:

- **Closed contract.** Every object in `output` sets `"additionalProperties": false`; `errors` lists every business
  error code it throws; `effects` lists what it changes outside its output; its id is its folder
  (`<connector>/<node>@<major>` at `nodes/v<major>/<connector>/<node>/`).
- **A fake.** `fake/` stands in for the service on `kit/fake-http.ts` (a service that is not HTTP runs for real in Docker,
  on `kit/docker.ts`) and answers the way the real one is documented
  to, failures included. A test scripts what the fake cannot do by itself: a 429, a 5xx, a dropped connection.
- **Red before green.** Each behaviour the contract promises has a test that failed before the code made it pass.
  The gate's own rules are held to it too: `scripts/checks.test.ts` breaks each rule and sees only it go red.
- **An idempotency key on writes.** A node with an effect passes `ctx.stepKey` as the service's idempotency key.
  When the service takes none (Telegram), it acts only when `ctx.stepStarts` is 1 and otherwise answers a
  `maybe_sent`-style output its contract declares, so a replayed step never acts twice unseen. Its contract's
  `nothingDone` names the errors after which nothing was sent (`rate_limited`), so the retry sends.
- **Passing errors retried.** An error that means nothing was done (`*_unreachable`, `*_rate_limited`,
  `*_overloaded`) is listed in the contract's `retryable`, so a durable run tries the step again instead of failing.
- **Secrets only via connections.** No handler reads `process.env` or `Bun.env`; no file holds something that looks
  like a real key; no error message carries a token.
- **Its own files only.** A node imports only files under its connector's `nodes/` (it is ejected alone) and the
  packages in its `package.json`; its fake and tests may also import `kit/`. Never another connector's files.

The gate also fails on `tsc --noEmit` and on any test, and when `index.json` no longer matches the folders.

## Against the real service

A fake only knows what the documentation says. `bun live/live.ts wordpress odoo` starts the real services in Docker,
ejects each connector into a new app and runs its nodes through `blokctl run`: every call has to answer, or fail with
the code it should. With no name it runs them all (`live/services.ts`): wordpress, woocommerce, nocodb, baserow,
mattermost, odoo, gitlab and ollama; elasticsearch, meilisearch, typesense, qdrant, weaviate, milvus and cratedb; grist,
ghost, strapi, matrix, rocketchat, zulip, gotify, nextcloud, searxng, gotenberg, mautic, invoice-ninja, growthbook and
taiga; ntfy, directus, neo4j, influxdb, influxdb3, chatwoot, gitea, loki, couchdb and opensearch. It needs Docker, `blokctl` and several GB of images, so it is not part of the
gate: run it after a change to one of those connectors.

Services that only exist hosted (`live/accounts.ts`: resend, upstash, turso, openrouter, elevenlabs, posthog, cloudinary,
clerk, auth0, customer-io, supabase) run on test accounts, with no Docker. [Stripe Projects](https://docs.stripe.com/projects) creates
the accounts and writes their keys to a `.env` outside this repository: `stripe projects add resend/email`, then
`bun --env-file=<that .env> live/live.ts resend`. Use free plans and test accounts only. Auth0 also needs its application
authorized for the Management API by hand (Applications > APIs), with read, create and update on users.
A person makes the accounts of groq (`GROQ_API_KEY`) and telegram: a bot from @BotFather (`TELEGRAM_BOT_TOKEN`) and the id
of a chat where someone pressed Start on it (`TELEGRAM_CHAT_ID`, in `getUpdates`). The run deletes what it sends there.
The same goes for anthropic (`ANTHROPIC_API_KEY`: paid, about a cent a run, on Claude Haiku 5.5; it needs BLOK 3.0.0-beta.34, as it
also reads a reply in pieces from a route), mistral (`MISTRAL_API_KEY`, a paid plan), clickup (`CLICKUP_TOKEN`) and shopify: an app
installed on a development store (`SHOPIFY_SHOP`, `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET`). asaas takes a sandbox key (`ASAAS_SANDBOX_API_KEY`) and
deletes the charges it makes. The app under test gets its keys
from the environment only: no file and no command line holds them.

## The n8n rule

n8n's integration list is a demand signal only: it says which services people connect. Its Sustainable Use License
forbids copying its node code, so never copy, translate or paraphrase n8n source, and never read it to write a
connector. Write each connector from the service's own public API documentation.

## License

Apache License 2.0, the same as BLOK: see [LICENSE](LICENSE). The code `blokctl` copies into your app comes under it.
