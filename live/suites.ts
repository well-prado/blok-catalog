// Marketing, invoices, feature flags and a vector database that need a database or an account of their own first.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Service } from "./live";
import { same } from "./values";

const PASSWORD = `Live-${crypto.randomUUID()}`;
const EMAIL = "live@example.com";
let segmentId = 0, projectId = 0, zulipUser = "";
let stopStrapi = () => {};

export const SUITES: Record<string, Service> = {
  milvus: {
    connector: "milvus",
    async up(kit) {
      const url = "http://localhost:18120";
      await kit.start("milvus", "milvusdb/milvus:v2.6.6", { ports: ["18120:19530"], env: { ETCD_USE_EMBED: "true", ETCD_DATA_DIR: "/var/lib/milvus/etcd", COMMON_STORAGETYPE: "local", DEPLOY_MODE: "STANDALONE", COMMON_SECURITY_AUTHORIZATIONENABLED: "true" }, args: ["milvus", "run", "standalone"] });
      const token = "root:Milvus";
      await kit.until(async () => {
        const made = await kit.json("POST", `${url}/v2/vectordb/collections/create`, { authorization: `Bearer ${token}` }, { collectionName: "books", dimension: 3, metricType: "COSINE", idType: "VarChar", autoID: false, params: { max_length: 64, consistencyLevel: "Strong" } });
        if (made.code) throw new Error(made.message);
      });
      return { connection: { url, token }, bad: { url, token: "root:wrong" } };
    },
    async cases(call) {
      const collection = "books";
      same("how many", (await call("two", "milvus/upsert@1", { collection, items: [{ id: "a", vector: [1, 0, 0], metadata: { lang: "pt", title: 'O "gato"' } }, { id: "b", vector: [0, 1, 0], metadata: { lang: "en", title: "Cat" } }] })).upserted, 2);
      await call("the same id again", "milvus/upsert@1", { collection, items: [{ id: "b", vector: [0, 1, 0], metadata: { lang: "en", title: "The cat" } }] });
      const near = await call("the nearest", "milvus/query@1", { collection, vector: [0, 1, 0], topK: 2, fields: ["title", "lang"] });
      same("the order", near.matches.map((m: any) => [m.id, m.metadata.title]), [["b", "The cat"], ["a", 'O "gato"']]);
      same("a filter with quotes", (await call("a value with quotes", "milvus/query@1", { collection, vector: [0, 1, 0], topK: 5, filter: { title: 'O "gato"' } })).matches.map((m: any) => m.id), ["a"]);
      same("a list", (await call("one of two", "milvus/query@1", { collection, vector: [0, 1, 0], topK: 5, filter: { lang: ["pt", "es"] } })).matches.map((m: any) => m.id), ["a"]);
      await call("one that is not there too", "milvus/delete-vectors@1", { collection, ids: ["a", "nope"] });
      same("what is left", (await call("after the delete", "milvus/query@1", { collection, vector: [1, 0, 0], topK: 5 })).matches.map((m: any) => m.id), ["b"]);
      await call("a vector of another size", "milvus/upsert@1", { collection, items: [{ id: "c", vector: [1] }] }, { fails: "invalid_input" });
      await call("no such collection", "milvus/query@1", { collection: "nope", vector: [1, 0, 0], topK: 1 }, { fails: "not_found" });
      await call("a wrong password", "milvus/query@1", { collection, vector: [1, 0, 0], topK: 1 }, { fails: "unauthorized", on: "bad" });
    },
  },

  mautic: {
    connector: "mautic",
    async up(kit) {
      const url = "http://localhost:18121";
      await kit.start("maria", "mariadb:11", { env: { MARIADB_ROOT_PASSWORD: PASSWORD, MARIADB_DATABASE: "mautic" } });
      await kit.until(() => kit.exec("maria", ["healthcheck.sh", "--connect", "--innodb_initialized"]));
      await kit.start("mautic", "mautic/mautic:6-apache", { ports: ["18121:80"], env: { MAUTIC_DB_HOST: "maria", MAUTIC_DB_PORT: "3306", MAUTIC_DB_USER: "root", MAUTIC_DB_PASSWORD: PASSWORD, MAUTIC_DB_DATABASE: "mautic" } });
      await kit.until(() => fetch(url, { redirect: "manual" }));
      const console_ = "cd /var/www/html && su -s /bin/sh -p www-data -c";
      await kit.exec("mautic", ["sh", "-c", `${console_} "php bin/console mautic:install ${url} -f --admin_firstname=Live --admin_lastname=Live --admin_username=live --admin_email=${EMAIL} --admin_password=${PASSWORD}"`]);
      // The two switches of its API settings page.
      await kit.exec("mautic", ["sh", "-c", `echo "\\$parameters['api_enabled'] = true; \\$parameters['api_enable_basic_auth'] = true;" >> /var/www/html/config/local.php && ${console_} "php bin/console cache:clear"`]);
      const auth = { authorization: `Basic ${btoa(`live:${PASSWORD}`)}` };
      segmentId = (await kit.until(() => kit.json("POST", `${url}/api/segments/new`, auth, { name: "Clientes", alias: "clientes", isPublished: 1 }))).list.id;
      return { connection: { url, username: "live", password: PASSWORD }, bad: { url, username: "live", password: "wrong" } };
    },
    async cases(call) {
      const { id } = await call("with tags and fields", "mautic/create-contact@1", { email: "ada@example.com", firstName: "Ada", lastName: "Lovelace", tags: ["vip"], fields: { city: "Londres" } });
      await call("without an e-mail", "mautic/create-contact@1", { firstName: "Bob" });
      const found = await call("by e-mail", "mautic/find-contacts@1", { email: "ada@example.com" });
      same("the contact", [found.total, found.contacts.map((c: any) => [c.id, c.email, c.firstName])], [1, [[id, "ada@example.com", "Ada"]]]);
      same("nobody", await call("an address nobody has", "mautic/find-contacts@1", { email: "x@example.com" }), { contacts: [], total: 0 });
      same("a page", (await call("one at a time", "mautic/find-contacts@1", { limit: 1, start: 1 })).contacts.length, 1);
      same("the new name", (await call("a field and a tag", "mautic/update-contact@1", { contactId: id, fields: { firstname: "Augusta" }, tags: ["-vip", "novo"] })).firstName, "Augusta");
      same("in", await call("a contact", "mautic/add-to-segment@1", { segmentId, contactId: id }), { added: true });
      await call("no such contact", "mautic/update-contact@1", { contactId: 999999, fields: { firstname: "x" } }, { fails: "not_found" });
      await call("no such segment", "mautic/add-to-segment@1", { segmentId: 999999, contactId: id }, { fails: "not_found" });
      await call("not an e-mail", "mautic/create-contact@1", { email: "ada" }, { fails: "invalid_input" });
      await call("a wrong password", "mautic/find-contacts@1", {}, { fails: "unauthorized", on: "bad" });
    },
  },

  "invoice-ninja": {
    connector: "invoice-ninja",
    handle: "invoiceninja",
    async up(kit) {
      const apiBase = "http://localhost:18123";
      await kit.start("maria", "mariadb:11", { env: { MARIADB_ROOT_PASSWORD: PASSWORD, MARIADB_DATABASE: "ninja" } });
      await kit.until(() => kit.exec("maria", ["healthcheck.sh", "--connect", "--innodb_initialized"]));
      const key = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64");
      await kit.start("ninja", "invoiceninja/invoiceninja-debian:5", { ports: ["18123:8000"], env: { APP_KEY: `base64:${key}`, APP_URL: apiBase, APP_ENV: "production", DB_CONNECTION: "mysql", DB_HOST: "maria", DB_DATABASE: "ninja", DB_USERNAME: "root", DB_PASSWORD: PASSWORD, IN_USER_EMAIL: EMAIL, IN_PASSWORD: PASSWORD, QUEUE_CONNECTION: "sync", MAIL_MAILER: "log" } });
      const login = await kit.until(async () => {
        // The image serves FastCGI only: PHP's own server stands in for nginx.
        await kit.exec("ninja", ["sh", "-c", "php -r 'exit(@fsockopen(\"127.0.0.1\", 8000) ? 0 : 1);' || (cd /var/www/html && nohup php artisan serve --host 0.0.0.0 --port 8000 > /tmp/serve.log 2>&1 &)"]);
        return kit.json("POST", `${apiBase}/api/v1/login`, { "x-requested-with": "XMLHttpRequest" }, { email: EMAIL, password: PASSWORD });
      }, 180);
      return { connection: { apiBase, token: login.data[0].token.token }, bad: { apiBase, token: "wrong" } };
    },
    async cases(call) {
      const client = await call("with a contact", "invoice-ninja/create-client@1", { name: "Padaria São João", email: "ana@example.com", firstName: "Ana", lastName: "Souza", vatNumber: "11.222.333/0001-81" });
      const { invoice } = await call("two lines", "invoice-ninja/create-invoice@1", { clientId: client.id, date: "2026-12-01", dueDate: "2026-12-31", number: "NF-1", publicNotes: "Obrigado", items: [{ description: "Pão", price: 1.5, quantity: 10 }, { description: "Bolo", price: 20 }] });
      same("the invoice", [invoice.number, invoice.clientId, invoice.amount, invoice.date, invoice.dueDate, invoice.status], ["NF-1", client.id, 35, "2026-12-01", "2026-12-31", "draft"]);
      const sent = await call("sent to the client", "invoice-ninja/create-invoice@1", { clientId: client.id, items: [{ description: "Pão", price: 2 }], send: true });
      same("its status and balance", [sent.invoice.status, sent.invoice.balance], ["sent", 2]);
      same("by number", (await call("by number", "invoice-ninja/list-invoices@1", { number: "NF-1" })).invoices.map((x: any) => x.id), [invoice.id]);
      const page = await call("a client's, one at a time", "invoice-ninja/list-invoices@1", { clientId: client.id, limit: 1, page: 2 });
      same("the page", [page.invoices.length, page.total], [1, 2]);
      await call("the same number", "invoice-ninja/create-invoice@1", { clientId: client.id, number: "NF-1", items: [{ description: "x", price: 1 }] }, { fails: "invalid_input" });
      await call("no such client", "invoice-ninja/create-invoice@1", { clientId: "nope", items: [{ description: "x", price: 1 }] }, { fails: "invalid_input" });
      await call("a wrong token", "invoice-ninja/list-invoices@1", {}, { fails: "unauthorized", on: "bad" });
    },
  },

  growthbook: {
    connector: "growthbook",
    async up(kit) {
      const apiHost = "http://localhost:18122";
      await kit.start("mongo", "mongo:8");
      await kit.start("growthbook", "growthbook/growthbook:latest", { ports: ["18122:3100"], env: { MONGODB_URI: "mongodb://mongo:27017/growthbook", JWT_SECRET: PASSWORD, ENCRYPTION_KEY: PASSWORD, APP_ORIGIN: "http://localhost:3000", API_HOST: apiHost } });
      const { token } = await kit.until(() => kit.json("POST", `${apiHost}/auth/firsttime`, {}, { email: EMAIL, name: "Live", password: PASSWORD, companyname: "Live" }));
      const user = { authorization: `Bearer ${token}` };
      const { organizations } = await kit.json("GET", `${apiHost}/user`, user);
      const { key } = await kit.json("POST", `${apiHost}/keys`, { ...user, "x-organization": organizations[0].id }, { description: "live", type: "admin" });
      const admin = { authorization: `Bearer ${key}` };
      const feature = (id: string, valueType: string, defaultValue: string, rules: unknown[]) =>
        kit.json("POST", `${apiHost}/api/v1/features`, admin, { id, owner: EMAIL, valueType, defaultValue, environments: { production: { enabled: true, rules } } });
      await feature("new-checkout", "boolean", "false", [{ type: "force", value: "true", condition: '{"country":"BR"}', description: "", enabled: true }]);
      await feature("limit", "number", "10", [{ type: "force", value: "50", condition: '{"plan":{"$in":["pro","team"]}}', description: "", enabled: true }]);
      const { sdkConnection } = await kit.json("POST", `${apiHost}/api/v1/sdk-connections`, admin, { name: "live", language: "nodejs", environment: "production" });
      return { connection: { apiHost, clientKey: sdkConnection.key }, bad: { apiHost, clientKey: "sdk-wrong" } };
    },
    async cases(call) {
      const on = await call("a rule that fits", "growthbook/evaluate@1", { feature: "new-checkout", attributes: { id: "u1", country: "BR" } });
      same("the flag", [on.value, on.on, on.source], [true, true, "force"]);
      const off = await call("a rule that does not", "growthbook/evaluate@1", { feature: "new-checkout", attributes: { id: "u1", country: "PT" } });
      same("its default", [off.value, off.on, off.source], [false, false, "defaultValue"]);
      same("a number", (await call("one of a list", "growthbook/evaluate@1", { feature: "limit", attributes: { id: "u1", plan: "team" } })).value, 50);
      const none = await call("no such feature", "growthbook/evaluate@1", { feature: "nope", default: "x" });
      same("the caller's default", [none.value, none.source], ["x", "unknownFeature"]);
      await call("a wrong key", "growthbook/evaluate@1", { feature: "limit" }, { fails: "unauthorized", on: "bad" });
    },
  },

  strapi: {
    connector: "strapi",
    async up(kit) {
      const url = "http://localhost:18124";
      // Strapi has no image of its own: a new project runs here, on a database in a container.
      await kit.start("postgres", "postgres:17-alpine", { ports: ["18127:5432"], env: { POSTGRES_PASSWORD: PASSWORD } });
      const base = mkdtempSync(join(tmpdir(), "blok-strapi-"));
      const app = join(base, "app");
      const run = (cmd: string[], cwd: string) => {
        const done = Bun.spawnSync(cmd, { cwd, stdout: "ignore", stderr: "pipe" });
        if (done.exitCode) throw new Error(`${cmd[0]} ${cmd[1]}: ${done.stderr.toString().slice(-400)}`);
      };
      run(["bunx", "create-strapi@latest", "app", "--non-interactive", "--skip-cloud", "--no-run", "--no-install", "--no-git-init", "--no-example", "--javascript", "--dbclient", "postgres", "--dbhost", "127.0.0.1", "--dbport", "18127", "--dbname", "postgres", "--dbusername", "postgres", "--dbpassword", PASSWORD], base);
      run(["bun", "install"], app);
      const api = join(app, "src/api/article");
      const file = (path: string, text: string) => (mkdirSync(dirname(join(api, path)), { recursive: true }), writeFileSync(join(api, path), text));
      file("content-types/article/schema.json", JSON.stringify({ kind: "collectionType", collectionName: "articles", info: { singularName: "article", pluralName: "articles", displayName: "Article" }, options: { draftAndPublish: true }, attributes: { title: { type: "string", required: true }, views: { type: "integer" } } }));
      for (const [folder, kind] of [["controllers", "Controller"], ["routes", "Router"], ["services", "Service"]])
        file(`${folder}/article.js`, `module.exports = require("@strapi/strapi").factories.createCore${kind}("api::article.article");`);
      const server = Bun.spawn(["node_modules/.bin/strapi", "start"], { cwd: app, env: { ...process.env, HOST: "127.0.0.1", PORT: "18124", NODE_ENV: "development" }, stdout: "ignore", stderr: "ignore" });
      stopStrapi = () => (server.kill("SIGKILL"), rmSync(base, { recursive: true, force: true }));
      process.on("exit", stopStrapi);
      const admin = await kit.until(() => kit.json("POST", `${url}/admin/register-admin`, {}, { email: EMAIL, password: PASSWORD, firstname: "Live", lastname: "Live" }));
      const token = await kit.json("POST", `${url}/admin/api-tokens`, { authorization: `Bearer ${admin.data.token}` }, { name: "live", description: "", type: "full-access", lifespan: null });
      return { connection: { url, apiToken: token.data.accessKey }, bad: { url, apiToken: "wrong" } };
    },
    async cases(call) {
      try {
        const type = "articles";
        const { document } = await call("published", "strapi/create-document@1", { type, data: { title: "Olá", views: 3 } });
        same("the document", [document.title, document.views], ["Olá", 3]);
        await call("a draft", "strapi/create-document@1", { type, data: { title: "Rascunho", views: 9 }, draft: true });
        same("only what is published", (await call("a filter", "strapi/list-documents@1", { type, filters: { views: { $gte: 3 } }, sort: "views:desc" })).documents.map((d: any) => d.title), ["Olá"]);
        const drafts = await call("the drafts, one at a time", "strapi/list-documents@1", { type, draft: true, sort: "views:desc", limit: 1 });
        same("the first draft", [drafts.documents[0].title, drafts.total], ["Rascunho", 2]);
        same("changed", (await call("one field", "strapi/update-document@1", { type, documentId: document.documentId, data: { views: 4 } })).document.views, 4);
        await call("without its title", "strapi/create-document@1", { type, data: { views: 1 } }, { fails: "invalid_input" });
        await call("no such field", "strapi/create-document@1", { type, data: { title: "x", nope: 1 } }, { fails: "invalid_input" });
        await call("a document", "strapi/delete-document@1", { type, documentId: document.documentId });
        await call("no such document", "strapi/update-document@1", { type, documentId: "nope", data: { views: 4 } }, { fails: "not_found" });
        await call("no such type", "strapi/list-documents@1", { type: "nope" }, { fails: "not_found" });
        await call("a wrong token", "strapi/list-documents@1", { type }, { fails: "unauthorized", on: "bad" });
      } finally {
        stopStrapi();
      }
    },
  },

  taiga: {
    connector: "taiga",
    async up(kit) {
      const apiBase = "http://localhost:18125";
      const rabbit = { RABBITMQ_DEFAULT_USER: "taiga", RABBITMQ_DEFAULT_PASS: PASSWORD, RABBITMQ_DEFAULT_VHOST: "taiga" };
      await kit.start("postgres", "postgres:17-alpine", { env: { POSTGRES_USER: "taiga", POSTGRES_PASSWORD: PASSWORD } });
      await kit.start("rabbit", "rabbitmq:4", { env: rabbit });
      await kit.until(() => kit.exec("postgres", ["pg_isready", "-U", "taiga", "-h", "127.0.0.1"]));
      await kit.until(() => kit.exec("rabbit", ["bash", "-c", "</dev/tcp/127.0.0.1/5672"]));
      await kit.start("taiga", "taigaio/taiga-back:latest", { ports: ["18125:8000"], env: { POSTGRES_DB: "taiga", POSTGRES_USER: "taiga", POSTGRES_PASSWORD: PASSWORD, POSTGRES_HOST: "postgres", TAIGA_SECRET_KEY: PASSWORD, TAIGA_SITES_SCHEME: "http", TAIGA_SITES_DOMAIN: "localhost:18125", RABBITMQ_USER: "taiga", RABBITMQ_PASS: PASSWORD, TAIGA_EVENTS_RABBITMQ_HOST: "rabbit", TAIGA_ASYNC_RABBITMQ_HOST: "rabbit", CELERY_ENABLED: "False" } });
      await kit.until(() => fetch(`${apiBase}/api/v1/`).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); }));
      await kit.exec("taiga", ["python", "manage.py", "shell", "-c", `from taiga.users.models import User; u = User.objects.create_superuser("live", "${EMAIL}", "${PASSWORD}"); u.verified_email = True; u.save()`]);
      const { auth_token } = await kit.json("POST", `${apiBase}/api/v1/auth`, {}, { type: "normal", username: "live", password: PASSWORD });
      projectId = (await kit.json("POST", `${apiBase}/api/v1/projects`, { authorization: `Bearer ${auth_token}` }, { name: "Loja", description: "x", creation_template: 1 })).id;
      return { connection: { apiBase: `${apiBase}/api/v1`, username: "live", password: PASSWORD }, bad: { apiBase: `${apiBase}/api/v1`, username: "live", password: "wrong" } };
    },
    async cases(call) {
      const { story } = await call("with tags", "taiga/create-user-story@1", { projectId, subject: "Pagar com Pix", description: "x", tags: ["pix"] });
      same("the story", [story.subject, story.ref, story.projectId, story.closed, story.tags], ["Pagar com Pix", 1, String(projectId), false, ["pix"]]);
      await call("another", "taiga/create-user-story@1", { projectId, subject: "Boleto" });
      const next = await call("a new subject and a comment", "taiga/update-user-story@1", { id: story.id, subject: "Pagar com Pix hoje", tags: ["pix", "urgente"], comment: "Feito" });
      same("what changed", [next.story.subject, next.story.tags], ["Pagar com Pix hoje", ["pix", "urgente"]]);
      const list = await call("by tag", "taiga/list-user-stories@1", { projectId, tags: "urgente", closed: false });
      same("the list", [list.stories.map((s: any) => s.id), list.total], [[story.id], 1]);
      await call("no such project", "taiga/create-user-story@1", { projectId: 999999, subject: "x" }, { fails: "invalid_input" });
      await call("no such story", "taiga/update-user-story@1", { id: "999999", subject: "x" }, { fails: "not_found" });
      await call("a wrong password", "taiga/list-user-stories@1", { projectId }, { fails: "unauthorized", on: "bad" });
    },
  },

  zulip: {
    connector: "zulip",
    async up(kit) {
      const url = "http://localhost:18126";
      await kit.start("database", "zulip/zulip-postgresql:14", { env: { POSTGRES_DB: "zulip", POSTGRES_USER: "zulip", POSTGRES_PASSWORD: PASSWORD } });
      await kit.start("memcached", "memcached:alpine", { flags: ["--entrypoint", "sh"], args: ["-euc", 'echo mech_list: plain > "$SASL_CONF_PATH"; echo "zulip@$HOSTNAME:$MEMCACHED_PASSWORD" > "$MEMCACHED_SASL_PWDB"; echo "zulip@localhost:$MEMCACHED_PASSWORD" >> "$MEMCACHED_SASL_PWDB"; exec memcached -S -l 0.0.0.0'], env: { SASL_CONF_PATH: "/home/memcache/memcached.conf", MEMCACHED_SASL_PWDB: "/home/memcache/memcached-sasl-db", MEMCACHED_PASSWORD: PASSWORD } });
      await kit.start("rabbitmq", "rabbitmq:4", { env: { RABBITMQ_DEFAULT_USER: "zulip", RABBITMQ_DEFAULT_PASS: PASSWORD } });
      await kit.start("redis", "redis:7-alpine", { args: ["redis-server", "--requirepass", PASSWORD] });
      // Zulip asks for 40,000 open files and for IPv6: not every machine lets a container have them.
      const LOWER = `sed -i "s/^minfds=.*/minfds=4096/" /home/zulip/deployments/current/puppet/zulip/templates/supervisor/supervisord.conf.erb /etc/supervisor/supervisord.conf && sed -i "/listen \\[::\\]/d" /home/zulip/deployments/current/puppet/zulip/templates/nginx/zulip-enterprise.template.erb /etc/nginx/sites-available/* && exec /sbin/entrypoint.sh app:run`;
      await kit.start("zulip", "zulip/docker-zulip:11.4-0", { ports: ["18126:80"], flags: ["--entrypoint", "sh"], args: ["-c", LOWER], env: {
        DB_HOST: "database", DB_HOST_PORT: "5432", DB_USER: "zulip", DISABLE_HTTPS: "True", SSL_CERTIFICATE_GENERATION: "self-signed", SETTING_MEMCACHED_LOCATION: "memcached:11211", SETTING_RABBITMQ_HOST: "rabbitmq", SETTING_REDIS_HOST: "redis",
        SECRETS_email_password: PASSWORD, SECRETS_rabbitmq_password: PASSWORD, SECRETS_postgres_password: PASSWORD, SECRETS_memcached_password: PASSWORD, SECRETS_redis_password: PASSWORD, SECRETS_secret_key: PASSWORD,
        SETTING_EXTERNAL_HOST: "localhost:18126", SETTING_ZULIP_ADMINISTRATOR: EMAIL, ZULIP_AUTH_BACKENDS: "EmailAuthBackend",
      } });
      await kit.until(() => fetch(`${url}/api/v1/server_settings`).then((r) => { if (r.status >= 500) throw new Error(`HTTP ${r.status}`); }), 240);
      await kit.exec("zulip", ["su", "zulip", "-c", `/home/zulip/deployments/current/manage.py create_realm --string-id= --password '${PASSWORD}' Live ${EMAIL} Live`]);
      const form = (path: string, fields: Record<string, string>, auth = "") => fetch(`${url}/api/v1/${path}`, { method: "POST", headers: auth ? { authorization: auth } : {}, body: new URLSearchParams(fields) }).then(async (r) => {
        if (!r.ok) throw new Error(`${path}: HTTP ${r.status} ${await r.text()}`);
        return (await r.json()) as any;
      });
      const { api_key: apiKey } = await form("fetch_api_key", { username: EMAIL, password: PASSWORD });
      await form("users/me/subscriptions", { subscriptions: JSON.stringify([{ name: "loja" }]) }, `Basic ${btoa(`${EMAIL}:${apiKey}`)}`);
      zulipUser = String((await kit.json("GET", `${url}/api/v1/users/me`, { authorization: `Basic ${btoa(`${EMAIL}:${apiKey}`)}` })).user_id);
      return { connection: { url, email: EMAIL, apiKey }, bad: { url, email: EMAIL, apiKey: "wrong" } };
    },
    async cases(call) {
      const first = await call("to a topic", "zulip/send-message@1", { channel: "loja", topic: "pedidos", content: "Oi **mundo**" });
      const second = await call("again", "zulip/send-message@1", { channel: "loja", topic: "pedidos", content: "Dois" });
      await call("to another topic", "zulip/send-message@1", { channel: "loja", topic: "outros", content: "Três" });
      await call("to a person", "zulip/send-message@1", { users: [zulipUser], content: "Só para você" });
      const list = await call("a topic", "zulip/list-messages@1", { channel: "loja", topic: "pedidos" });
      same("the messages", list.messages.map((m: any) => [m.id, m.content]).sort(), [[first.id, "Oi **mundo**"], [second.id, "Dois"]]);
      same("before the second", (await call("before one", "zulip/list-messages@1", { channel: "loja", topic: "pedidos", before: second.id })).messages.map((m: any) => m.id), [first.id]);
      await call("no such channel", "zulip/send-message@1", { channel: "nope", topic: "x", content: "x" }, { fails: "not_found" });
      await call("no such person", "zulip/send-message@1", { users: ["nobody@example.com"], content: "x" }, { fails: "invalid_input" });
      await call("a wrong key", "zulip/send-message@1", { channel: "loja", topic: "x", content: "x" }, { fails: "unauthorized", on: "bad" });
    },
  },
};
