// Notifications, content, graphs, time series, support, code and logs on servers a team runs itself.
import type { Kit, Service } from "./live";
import { PNG, same } from "./values";

const PASSWORD = `Live-${crypto.randomUUID()}`;
const EMAIL = "live@example.com";
const TOKEN = `live-${crypto.randomUUID()}`;
const base64 = (text: string) => Buffer.from(text).toString("base64");
const iso = (ms: number) => new Date(ms).toISOString();
const answers = (url: string) => fetch(url).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); });
let inboxId = 0, agentId = 0;
let hooks: ReturnType<typeof Bun.serve> | undefined;
let hooked: { headers: Headers; body: string }[] = [];

const listenForHooks = () => {
  hooked = [];
  hooks = Bun.serve({ port: 0, hostname: "0.0.0.0", fetch: async (req) => (hooked.push({ headers: req.headers, body: await req.text() }), new Response("ok")) });
  return hooks.port;
};
const nextHook = (kit: Kit, saying: string) => kit.until(async () => {
  const hook = hooked.find((x) => x.body.includes(saying));
  if (!hook) throw new Error("no webhook arrived");
  return hook;
}, 30);

// What InfluxDB 2 and 3 answer alike.
const POINTS = [1, 2, 3].map((x) => ({ measurement: "cpu load", tags: { host: x === 3 ? "b, c" : "a" }, fields: { value: x, n: x, note: `say "${x}"`, up: x > 1 }, time: iso(Date.now() - 60_000 + x) }));
const influxCases = async (call: Parameters<Service["cases"]>[0]) => {
  same("how many", (await call("three", "influxdb/write-points@1", { bucket: "metrics", points: POINTS, integers: ["n"] })).written, 3);
  await call("the same again", "influxdb/write-points@1", { bucket: "metrics", points: POINTS, integers: ["n"] });
  const mean = await call("a mean by tag, with a parameter", "influxdb/query@1", { bucket: "metrics", q: 'SELECT mean(value) AS m, count(n) AS n FROM "cpu load" WHERE value < $top GROUP BY host', params: { top: 10 } });
  same("the means", mean.rows.map((r: any) => [r.host, r.m, r.n]).sort(), [["a", 1.5, 2], ["b, c", 3, 1]]);
  await call("a query that does not parse", "influxdb/query@1", { bucket: "metrics", q: "SELECT * FRM cpu" }, { fails: "invalid_input" });
  await call("no such bucket", "influxdb/query@1", { bucket: "nope", q: "SELECT * FROM cpu" }, { fails: "not_found" });
  await call("a text where a number was", "influxdb/write-points@1", { bucket: "metrics", points: [{ measurement: "cpu load", fields: { value: "x" }, time: iso(Date.now()) }] }, { fails: "invalid_input" });
  await call("a wrong token", "influxdb/write-points@1", { bucket: "metrics", points: POINTS }, { fails: "unauthorized", on: "bad" });
};

export const HOSTED: Record<string, Service> = {
  ntfy: {
    connector: "ntfy",
    async up(kit) {
      const apiBase = "http://localhost:18130";
      await kit.start("ntfy", "binwiederhier/ntfy:latest", { ports: ["18130:80"], args: ["serve"], env: { NTFY_BASE_URL: apiBase, NTFY_AUTH_FILE: "/tmp/user.db", NTFY_AUTH_DEFAULT_ACCESS: "deny-all", NTFY_CACHE_FILE: "/tmp/cache.db", NTFY_ATTACHMENT_CACHE_DIR: "/tmp" } });
      await kit.until(() => answers(`${apiBase}/v1/health`));
      await kit.exec("ntfy", ["sh", "-c", `NTFY_PASSWORD=${PASSWORD} ntfy user add --role=admin live`]);
      return { connection: { apiBase, username: "live", password: PASSWORD }, bad: { apiBase, accessToken: "tk_wrong" } };
    },
    async cases(call) {
      const now = await call("everything it has", "ntfy/publish-message@1", { topic: "loja", title: "Ação", message: "**Pago** 🎉", priority: 5, tags: ["tada", "vip"], markdown: true, openUrl: "https://example.com/42", buttons: [{ label: "Ver", url: "https://example.com" }] });
      const later = await call("scheduled, under a name", "ntfy/publish-message@1", { topic: "loja", message: "depois", sendAt: iso(Date.now() + 3_600_000), sequenceId: "pedido-42" });
      const file = await call("a file", "ntfy/publish-file@1", { topic: "loja", filename: "ação.txt", contentBase64: base64("olá"), message: "Anexo é", tags: ["a", "b"] });
      if (!file.fileUrl) throw new Error("no address for the file");
      const list = await call("delivered", "ntfy/list-messages@1", { topic: "loja" });
      same("the messages", list.messages.map((m: any) => [m.id, m.title, m.message, m.priority, m.tags]), [[now.id, "Ação", "**Pago** 🎉", 5, ["tada", "vip"]], [file.id, null, "Anexo é", 3, ["a", "b"]]]);
      same("after one", (await call("after a message", "ntfy/list-messages@1", { topic: "loja", since: now.id, scheduled: true })).messages.map((m: any) => m.id).sort(), [later.id, file.id].sort());
      await call("the scheduled one", "ntfy/delete-message@1", { topic: "loja", sequenceId: "pedido-42" });
      same("gone", (await call("with the scheduled", "ntfy/list-messages@1", { topic: "loja", scheduled: true })).messages.map((m: any) => m.id), [now.id, file.id]);
      await call("too soon ahead", "ntfy/publish-message@1", { topic: "loja", message: "x", sendAt: iso(Date.now() + 10 * 86_400_000) }, { fails: "invalid_input" });
      await call("a wrong token", "ntfy/publish-message@1", { topic: "loja", message: "x" }, { fails: "unauthorized", on: "bad" });
    },
  },

  directus: {
    connector: "directus",
    async up(kit) {
      const url = "http://localhost:18131";
      await kit.start("directus", "directus/directus:latest", { ports: ["18131:8055"], env: { HOST: "0.0.0.0", SECRET: PASSWORD, ADMIN_EMAIL: EMAIL, ADMIN_PASSWORD: PASSWORD, ADMIN_TOKEN: TOKEN, DB_CLIENT: "sqlite3", DB_FILENAME: "/directus/database/live.db" } });
      await kit.until(() => answers(`${url}/server/ping`));
      const field = (name: string, type: string, schema = {}) => ({ field: name, type, schema });
      await kit.json("POST", `${url}/collections`, { authorization: `Bearer ${TOKEN}` }, { collection: "articles", schema: {}, meta: {}, fields: [field("id", "integer", { is_primary_key: true, has_auto_increment: true }), field("title", "string", { is_unique: true, is_nullable: false }), field("views", "integer")] });
      return { connection: { url, token: TOKEN }, bad: { url, token: "wrong" } };
    },
    async cases(call) {
      const collection = "articles";
      same("the item", (await call("one", "directus/create-item@1", { collection, data: { title: "Olá", views: 3 } })).item, { id: 1, title: "Olá", views: 3 });
      await call("another", "directus/create-item@1", { collection, data: { title: "Tchau", views: 9 } });
      same("a filter and a page", await call("sorted, one at a time", "directus/list-items@1", { collection, filter: { views: { _gt: 1 } }, sort: ["-views"], fields: ["id", "title"], limit: 1, page: 2 }), { items: [{ id: 1, title: "Olá" }], total: 2 });
      same("changed", (await call("one field", "directus/update-item@1", { collection, id: "1", data: { views: 4 } })).item.views, 4);
      same("read", (await call("one", "directus/get-item@1", { collection, id: "1" })).item.views, 4);
      const file = await call("an image", "directus/upload-file@1", { filename: "a.png", contentBase64: PNG, contentType: "image/png", title: "Foto" });
      same("its size", file.size, Buffer.from(PNG, "base64").length);
      await call("a title that is taken", "directus/create-item@1", { collection, data: { title: "Olá" } }, { fails: "conflict" });
      await call("without its title", "directus/create-item@1", { collection, data: { views: 1 } }, { fails: "invalid_input" });
      await call("no such item", "directus/update-item@1", { collection, id: "99", data: { views: 4 } }, { fails: "forbidden" });
      await call("no such collection", "directus/list-items@1", { collection: "nope" }, { fails: "forbidden" });
      await call("one", "directus/delete-item@1", { collection, id: "1" });
      await call("the same", "directus/delete-item@1", { collection, id: "1" });
      await call("a wrong token", "directus/list-items@1", { collection }, { fails: "unauthorized", on: "bad" });
    },
  },

  neo4j: {
    connector: "neo4j",
    async up(kit) {
      const url = "http://localhost:18132";
      await kit.start("neo4j", "neo4j:community", { ports: ["18132:7474"], env: { NEO4J_AUTH: `neo4j/${PASSWORD}` } });
      const auth = { authorization: `Basic ${btoa(`neo4j:${PASSWORD}`)}` };
      await kit.until(() => kit.json("POST", `${url}/db/neo4j/query/v2`, auth, { statement: "CREATE CONSTRAINT email FOR (p:Person) REQUIRE p.email IS UNIQUE" }));
      return { connection: { url, username: "neo4j", password: PASSWORD }, bad: { url, username: "neo4j", password: "wrong" } };
    },
    async cases(call) {
      const people = { label: "Person", key: "email", items: [{ email: "ana@example.com", name: "Ana" }, { email: "bob@example.com", name: "Bob" }] };
      same("two new", await call("people", "neo4j/upsert-nodes@1", people), { count: 2, created: 2 });
      same("none new", await call("the same people", "neo4j/upsert-nodes@1", people), { count: 2, created: 0 });
      const knows = { type: "KNOWS", from: { label: "Person", key: "email" }, to: { label: "Person", key: "email" }, items: [{ from: "ana@example.com", to: "bob@example.com", properties: { since: 2020 } }, { from: "ana@example.com", to: "nobody@example.com" }] };
      same("one found both ends", await call("one to nobody", "neo4j/upsert-relationships@1", knows), { count: 1, created: 1 });
      same("the same", await call("again", "neo4j/upsert-relationships@1", knows), { count: 1, created: 0 });
      const { rows } = await call("a path, with a parameter", "neo4j/query@1", { statement: "MATCH (a:Person)-[r:KNOWS]->(b) WHERE a.name = $name RETURN b.name AS friend, r.since AS since, a", params: { name: "Ana" } });
      same("the friend", [rows[0].friend, rows[0].since, rows[0].a.labels, rows[0].a.properties.name], ["Bob", 2020, ["Person"], "Ana"]);
      same("the changes", (await call("a statement", "neo4j/write@1", { statement: "MATCH (p:Person {email: $e}) SET p.age = $age RETURN p.age AS age", params: { e: "ana@example.com", age: 36 } })).changes.propertiesSet, 1);
      await call("a write in a read", "neo4j/query@1", { statement: "CREATE (:X)" }, { fails: "invalid_input" });
      await call("an e-mail that is taken", "neo4j/write@1", { statement: "CREATE (:Person {email: 'ana@example.com'})" }, { fails: "conflict" });
      await call("a division by zero", "neo4j/query@1", { statement: "UNWIND [1, 0] AS x RETURN 1 / x AS y" }, { fails: "invalid_input" });
      await call("a missing parameter", "neo4j/query@1", { statement: "RETURN $x" }, { fails: "invalid_input" });
      await call("a wrong password", "neo4j/query@1", { statement: "RETURN 1" }, { fails: "unauthorized", on: "bad" });
    },
  },

  influxdb: {
    connector: "influxdb",
    async up(kit) {
      const url = "http://localhost:18133";
      await kit.start("influxdb", "influxdb:2", { ports: ["18133:8086"], env: { DOCKER_INFLUXDB_INIT_MODE: "setup", DOCKER_INFLUXDB_INIT_USERNAME: "live", DOCKER_INFLUXDB_INIT_PASSWORD: PASSWORD, DOCKER_INFLUXDB_INIT_ORG: "loja", DOCKER_INFLUXDB_INIT_BUCKET: "metrics", DOCKER_INFLUXDB_INIT_ADMIN_TOKEN: TOKEN } });
      await kit.until(() => kit.json("GET", `${url}/api/v2/buckets?name=metrics`, { authorization: `Token ${TOKEN}` }).then((x) => { if (!x.buckets.length) throw new Error("no bucket yet"); }));
      return { connection: { url, token: TOKEN, org: "loja" }, bad: { url, token: "wrong", org: "loja" } };
    },
    async cases(call) {
      await influxCases(call);
      const flux = await call("the last of each", "influxdb/query-flux@1", { flux: 'from(bucket: "metrics") |> range(start: -1h) |> filter(fn: (r) => r.host == "a") |> last()' });
      same("a type for each field", Object.fromEntries(flux.rows.map((r: any) => [r._field, r._value])), { n: 2, note: 'say "2"', up: true, value: 2 });
      await call("Flux that does not compile", "influxdb/query-flux@1", { flux: "from(bucket:" }, { fails: "invalid_input" });
      await call("Flux with no such bucket", "influxdb/query-flux@1", { flux: 'from(bucket: "nope") |> range(start: -1h)' }, { fails: "not_found" });
    },
  },

  influxdb3: {
    connector: "influxdb",
    async up(kit) {
      const url = "http://localhost:18134";
      await kit.start("influxdb3", "influxdb:3-core", { ports: ["18134:8181"], args: ["influxdb3", "serve", "--node-id", "live", "--object-store", "memory", "--http-bind", "0.0.0.0:8181"] });
      const { token } = await kit.until(() => kit.json("POST", `${url}/api/v3/configure/token/admin`, {}));
      return { connection: { url, token }, bad: { url, token: "wrong" } };
    },
    async cases(call) {
      await influxCases(call);
      same("SQL", (await call("SQL with a parameter", "influxdb/query-sql@1", { database: "metrics", sql: 'SELECT host, n, note, up FROM "cpu load" WHERE host = $h ORDER BY n', params: { h: "a" } })).rows, [{ host: "a", n: 1, note: 'say "1"', up: false }, { host: "a", n: 2, note: 'say "2"', up: true }]);
      await call("SQL that does not parse", "influxdb/query-sql@1", { database: "metrics", sql: "SELEC" }, { fails: "invalid_input" });
      await call("SQL with no such database", "influxdb/query-sql@1", { database: "nope", sql: "SELECT 1" }, { fails: "not_found" });
    },
  },

  chatwoot: {
    connector: "chatwoot",
    async up(kit) {
      const url = "http://localhost:18138";
      await kit.start("postgres", "pgvector/pgvector:pg17", { env: { POSTGRES_PASSWORD: PASSWORD } });
      await kit.start("redis", "redis:7-alpine");
      await kit.until(() => kit.exec("postgres", ["pg_isready", "-U", "postgres", "-h", "127.0.0.1"]));
      const env = { SECRET_KEY_BASE: PASSWORD.repeat(2), FRONTEND_URL: url, POSTGRES_HOST: "postgres", POSTGRES_USERNAME: "postgres", POSTGRES_PASSWORD: PASSWORD, REDIS_URL: "redis://redis:6379", RAILS_ENV: "production", NODE_ENV: "production", INSTALLATION_ENV: "docker", RAILS_LOG_TO_STDOUT: "true", SAFE_FETCH_ALLOW_PRIVATE_NETWORK: "true" };
      await kit.start("chatwoot", "chatwoot/chatwoot:latest", { ports: ["18138:3000"], env, flags: ["--entrypoint", "sh"], args: ["-c", "bundle exec rails db:chatwoot_prepare && (bundle exec sidekiq -C config/sidekiq.yml & exec bundle exec rails s -p 3000 -b 0.0.0.0)"] });
      await kit.until(() => answers(`${url}/api`), 180);
      const hook = `http://${await kit.gateway()}:${listenForHooks()}/`;
      const seed = `a = Account.create!(name: "Loja"); u = User.new(name: "Live", email: "${EMAIL}", password: "${PASSWORD}!A1"); u.skip_confirmation!; u.save!
        AccountUser.create!(account: a, user: u, role: :administrator); c = Channel::Api.create!(account: a); i = Inbox.create!(account: a, name: "Site", channel: c); InboxMember.create!(user: u, inbox: i)
        w = Webhook.create!(account: a, url: "${hook}", subscriptions: ["message_created"]); Label.create!(account: a, title: "vip")
        puts "SEED #{a.id} #{i.id} #{u.id} #{u.access_token.token} #{w.secret}"`;
      const out = await kit.exec("chatwoot", ["bundle", "exec", "rails", "runner", seed]);
      const [, account, inbox, agent, accessToken, webhookSecret] = /SEED (\d+) (\d+) (\d+) (\S+) (\S+)/.exec(out)!;
      [inboxId, agentId] = [Number(inbox), Number(agent)];
      return { connection: { url, accountId: account!, accessToken: accessToken!, webhookSecret: webhookSecret! }, bad: { url, accountId: account!, accessToken: "wrong" } };
    },
    async cases(call, kit) {
      try {
        const ana = { name: "Ana", email: "ana@example.com", phone: "+5511999999999", identifier: "u1", customAttributes: { plan: "pro" } };
        const { contact } = await call("a person", "chatwoot/create-contact@1", { ...ana, inboxId });
        same("the contact", [contact.name, contact.email, contact.phone, contact.customAttributes], [ana.name, ana.email, ana.phone, ana.customAttributes]);
        await call("the same e-mail", "chatwoot/create-contact@1", { email: ana.email }, { fails: "conflict" });
        await call("a phone that is none", "chatwoot/create-contact@1", { phone: "123" }, { fails: "invalid_input" });
        const found = await call("by e-mail", "chatwoot/find-contacts@1", { query: ana.email });
        same("who was found", [found.contacts.map((c: any) => c.id), found.total, found.more], [[contact.id], 1, false]);
        same("the new name", (await call("a name", "chatwoot/update-contact@1", { contactId: contact.id, name: "Ana Souza" })).contact.name, "Ana Souza");
        const { conversationId } = await call("with a message", "chatwoot/create-conversation@1", { contactId: contact.id, inboxId, message: "Olá" });
        const hook = await nextHook(kit, '"message_created"');
        const event = await call("a real webhook", "chatwoot/verify-webhook@1", { signature: hook.headers.get("x-chatwoot-signature"), timestamp: hook.headers.get("x-chatwoot-timestamp"), body: hook.body });
        same("the event", [event.event, event.conversationId, event.kind, event.text], ["message_created", conversationId, "outgoing", "Olá"]);
        await call("a note", "chatwoot/send-message@1", { conversationId, text: "nota", private: true });
        await call("as the customer", "chatwoot/send-message@1", { conversationId, text: "oi", kind: "incoming" });
        const { messages } = await call("all of them", "chatwoot/list-messages@1", { conversationId });
        same("the messages", messages.filter((m: any) => m.kind !== "activity").map((m: any) => [m.kind, m.text, m.private]), [["outgoing", "Olá", false], ["outgoing", "nota", true], ["incoming", "oi", false]]);
        same("the labels", (await call("one", "chatwoot/set-labels@1", { conversationId, labels: ["vip"] })).labels, ["vip"]);
        await call("to an agent", "chatwoot/assign-conversation@1", { conversationId, assigneeId: agentId });
        const list = await call("by label and agent", "chatwoot/list-conversations@1", { labels: ["vip", "nope"], assignee: "me", status: "all" });
        same("the list", [list.conversations.map((c: any) => [c.id, c.contactName, c.assigneeId, c.labels]), list.total], [[[conversationId, "Ana Souza", agentId, ["vip"]]], 1]);
        await call("nobody", "chatwoot/assign-conversation@1", { conversationId, assigneeId: 0 });
        same("snoozed", (await call("until a time", "chatwoot/set-status@1", { conversationId, status: "snoozed", snoozedUntil: iso(Date.now() + 86_400_000) })).status, "snoozed");
        await call("no such conversation", "chatwoot/send-message@1", { conversationId: 999, text: "x" }, { fails: "not_found" });
        await call("a wrong token", "chatwoot/find-contacts@1", { query: "x" }, { fails: "unauthorized", on: "bad" });
      } finally {
        hooks?.stop(true);
      }
    },
  },

  gitea: {
    connector: "gitea",
    async up(kit) {
      const url = "http://localhost:18135";
      await kit.start("gitea", "gitea/gitea:latest", { ports: ["18135:3000"], env: { GITEA__security__INSTALL_LOCK: "true", GITEA__server__ROOT_URL: `${url}/`, GITEA__database__DB_TYPE: "sqlite3", GITEA__security__ALLOWED_HOST_LIST: await kit.gateway() } });
      await kit.until(() => answers(`${url}/api/healthz`));
      const git = (args: string) => kit.exec("gitea", ["su", "git", "-c", `gitea admin user ${args}`]);
      await git(`create --username live --password ${PASSWORD} --email ${EMAIL} --admin --must-change-password=false`);
      const token = (await git("generate-access-token --username live --scopes all --raw")).trim().split("\n").at(-1)!;
      const api = (path: string, body: unknown) => kit.json("POST", `${url}/api/v1${path}`, { authorization: `token ${token}` }, body);
      await api("/user/repos", { name: "loja", auto_init: true, default_branch: "main" });
      await api("/repos/live/loja/labels", { name: "bug", color: "#ff0000" });
      await api("/repos/live/loja/labels", { name: "pix", color: "#00ff00" });
      await api("/repos/live/loja/hooks", { type: "gitea", active: true, events: ["issues"], config: { url: `http://${await kit.gateway()}:${listenForHooks()}/`, content_type: "json", secret: PASSWORD } });
      return { connection: { url, token, webhookSecret: PASSWORD }, bad: { url, token: "wrong" } };
    },
    async cases(call, kit) {
      try {
        const repo = "live/loja";
        const { number } = await call("with a label, a person and a date", "gitea/create-issue@1", { repo, title: "Bug", body: "x", labels: ["bug"], assignees: ["live"], dueDate: "2090-01-02" });
        const hook = await nextHook(kit, '"opened"');
        const event = await call("a real webhook", "gitea/verify-webhook@1", { signature: hook.headers.get("x-gitea-signature"), event: hook.headers.get("x-gitea-event"), body: hook.body });
        same("the event", [event.event, event.action, event.repo, event.number, event.sender], ["issues", "opened", repo, number, "live"]);
        const issue = await call("one", "gitea/get-issue@1", { repo, number });
        same("the issue", [issue.title, issue.labels, issue.assignees, issue.dueDate?.slice(0, 10)], ["Bug", ["bug"], ["live"], "2090-01-02"]);
        await call("no such label", "gitea/create-issue@1", { repo, title: "x", labels: ["nope"] }, { fails: "invalid_input" });
        await call("on it", "gitea/add-comment@1", { repo, number, body: "Feito" });
        const closed = await call("closed, with other labels", "gitea/update-issue@1", { repo, number, state: "closed", labels: ["pix"] });
        same("what changed", [closed.state, closed.labels], ["closed", ["pix"]]);
        const list = await call("by label", "gitea/list-issues@1", { repo, state: "all", labels: ["pix"] });
        same("the list", [list.issues.map((x: any) => x.number), list.total], [[number], 1]);
        await call("two files on a new branch", "gitea/commit-files@1", { repo, message: "Docs", branch: "main", newBranch: "docs", files: [{ path: "docs/ação b.md", text: "Olá" }, { path: "README.md", text: "Novo" }] });
        same("the file", (await call("of the branch", "gitea/get-file@1", { repo, path: "docs/ação b.md", ref: "docs" })).text, "Olá");
        await call("a file to delete", "gitea/commit-files@1", { repo, message: "Limpa", branch: "docs", files: [{ path: "docs/ação b.md", delete: true }] });
        await call("the deleted file", "gitea/get-file@1", { repo, path: "docs/ação b.md", ref: "docs" }, { fails: "not_found" });
        const pull = await call("between branches", "gitea/create-pull-request@1", { repo, title: "Docs", sourceBranch: "docs", targetBranch: "main", labels: ["pix"] });
        await call("the same branches", "gitea/create-pull-request@1", { repo, title: "Docs", sourceBranch: "docs", targetBranch: "main" }, { fails: "conflict" });
        const pulls = await call("the open ones", "gitea/list-pull-requests@1", { repo });
        same("the pull request", [pulls.pullRequests.map((x: any) => [x.number, x.sourceBranch, x.targetBranch]), pulls.total], [[[pull.number, "docs", "main"]], 1]);
        await call("with its tag", "gitea/create-release@1", { repo, tag: "v1", body: "Primeira" });
        await call("the same tag", "gitea/create-release@1", { repo, tag: "v1" }, { fails: "conflict" });
        await call("no such workflow", "gitea/run-workflow@1", { repo, workflow: "nope.yml", ref: "main" }, { fails: "not_found" });
        await call("no such repository", "gitea/list-issues@1", { repo: "live/nope" }, { fails: "not_found" });
        await call("a wrong token", "gitea/list-issues@1", { repo }, { fails: "unauthorized", on: "bad" });
      } finally {
        hooks?.stop(true);
      }
    },
  },

  loki: {
    connector: "loki",
    async up(kit) {
      const url = "http://localhost:18136";
      await kit.start("loki", "grafana/loki:latest", { ports: ["18136:3100"] });
      await kit.until(() => answers(`${url}/ready`));
      return { connection: { url } };
    },
    async cases(call) {
      const at = iso(Date.now() - 60_000).slice(0, -1);
      const logs = { labels: { app: "loja" }, lines: [{ time: `${at}111111Z`, line: "um", metadata: { trace: "t1" } }, { time: `${at}222Z`, line: '{"erro":"dois"}', labels: { level: "error" } }] };
      await call("two streams", "loki/push-logs@1", logs);
      await call("the same again", "loki/push-logs@1", logs);
      const { lines } = await call("oldest first", "loki/query-logs@1", { query: '{app="loja"}', order: "oldest" });
      same("the lines, once each", lines.map((x: any) => [x.time, x.line]), [[`${at}111111Z`, "um"], [`${at}222Z`, '{"erro":"dois"}']]);
      same("the newest", (await call("one", "loki/query-logs@1", { query: '{app="loja"}', limit: 1 })).lines.map((x: any) => x.line), ['{"erro":"dois"}']);
      same("how many", (await call("a count by level", "loki/query-metric@1", { query: 'sum by (level) (count_over_time({app="loja", level="error"}[1h]))' })).values, [{ labels: { level: "error" }, value: 1 }]);
      same("the apps", (await call("of a label", "loki/list-label-values@1", { label: "app" })).values, ["loja"]);
      await call("a query that does not parse", "loki/query-logs@1", { query: "{app=}" }, { fails: "invalid_input" });
      await call("a count where lines go", "loki/query-logs@1", { query: 'count_over_time({app="loja"}[1h])' }, { fails: "invalid_input" });
      await call("a line that is too old", "loki/push-logs@1", { labels: { app: "loja" }, lines: [{ time: "2020-01-01T00:00:00Z", line: "x" }] }, { fails: "invalid_input" });
    },
  },

  couchdb: {
    connector: "couchdb",
    async up(kit) {
      const url = "http://localhost:18137";
      await kit.start("couchdb", "couchdb:3", { ports: ["18137:5984"], env: { COUCHDB_USER: "live", COUCHDB_PASSWORD: PASSWORD } });
      await kit.until(() => kit.json("PUT", `${url}/loja`, { authorization: `Basic ${btoa(`live:${PASSWORD}`)}` }));
      return { connection: { url, username: "live", password: PASSWORD }, bad: { url, username: "live", password: "wrong" } };
    },
    async cases(call) {
      const doc = { database: "loja", id: "pedido:1/a" };
      const first = await call("a new one", "couchdb/save-document@1", { ...doc, document: { kind: "pedido", total: 3 } });
      await call("without its rev", "couchdb/save-document@1", { ...doc, document: { total: 4 } }, { fails: "conflict" });
      await call("with its rev", "couchdb/save-document@1", { ...doc, document: { kind: "pedido", total: 4 }, rev: first.rev });
      const third = await call("over what is there", "couchdb/save-document@1", { ...doc, document: { kind: "pedido", total: 5 }, overwrite: true });
      await call("over nothing", "couchdb/save-document@1", { database: "loja", id: "b", document: { kind: "pedido", total: 9 }, overwrite: true });
      same("what it says", await call("one", "couchdb/get-document@1", doc), { document: { kind: "pedido", total: 5 }, rev: third.rev });
      const page = await call("a selector, one at a time", "couchdb/find-documents@1", { database: "loja", selector: { total: { $gt: 1 } }, fields: ["total"], limit: 1 });
      const next = await call("the next page", "couchdb/find-documents@1", { database: "loja", selector: { total: { $gt: 1 } }, fields: ["total"], limit: 1, cursor: page.cursor });
      same("both", [page.documents[0].total, next.documents[0].total].sort(), [5, 9]);
      same("deleted", await call("one", "couchdb/delete-document@1", { database: "loja", id: "b" }), { deleted: true });
      same("not there", await call("the same", "couchdb/delete-document@1", { database: "loja", id: "b" }), { deleted: false });
      const changes = await call("with documents", "couchdb/list-changes@1", { database: "loja", withDocuments: true });
      same("the changes", [changes.changes.map((x: any) => [x.id, x.deleted, x.document?.total ?? null]).sort(), changes.pending], [[["b", true, null], ["pedido:1/a", false, 5]], 0]);
      same("nothing since", (await call("since then", "couchdb/list-changes@1", { database: "loja", since: changes.since })).changes, []);
      await call("no such document", "couchdb/get-document@1", { database: "loja", id: "nope" }, { fails: "not_found" });
      await call("a selector that is wrong", "couchdb/find-documents@1", { database: "loja", selector: { total: { $nope: 1 } } }, { fails: "invalid_input" });
      await call("a wrong password", "couchdb/get-document@1", doc, { fails: "unauthorized", on: "bad" });
    },
  },
};
