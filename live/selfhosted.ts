// Sites, chats, files and tools a team hosts itself, each in its own container.
import type { Kit, Service } from "./live";
import { PNG, same } from "./values";

const PASSWORD = `Live-${crypto.randomUUID()}`;
const base64 = (text: string) => Buffer.from(text).toString("base64");
let docId = "", roomId = "", gotify = { authorization: "" };
let results: ReturnType<typeof Bun.serve> | undefined;

export const SELFHOSTED: Record<string, Service> = {
  grist: {
    connector: "grist",
    async up(kit) {
      const url = "http://localhost:18111";
      await kit.start("grist", "gristlabs/grist:latest", { ports: ["18111:8484"], env: { APP_HOME_URL: url, GRIST_DEFAULT_EMAIL: "live@example.com", GRIST_SINGLE_ORG: "docs", GRIST_SANDBOX_FLAVOR: "unsandboxed", GRIST_IN_SERVICE: "true" } });
      // Its only user signs in by asking; the session then makes an API key.
      const cookie = await kit.until(async () => {
        const res = await fetch(`${url}/o/docs/login`, { redirect: "manual" });
        const set = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
        if (!set) throw new Error(`no session: HTTP ${res.status}`);
        return set;
      });
      const res = await fetch(`${url}/api/profile/apikey`, { method: "POST", headers: { cookie, "x-requested-with": "XMLHttpRequest", "content-type": "application/json" }, body: "{}" });
      const apiKey = await res.text();
      if (!res.ok) throw new Error(`no API key: HTTP ${res.status} ${apiKey.slice(0, 200)}`);
      const auth = { authorization: `Bearer ${apiKey}` };
      const [workspace] = await kit.json("GET", `${url}/api/orgs/current/workspaces`, auth);
      docId = await kit.json("POST", `${url}/api/workspaces/${workspace.id}/docs`, auth, { name: "live" });
      await kit.json("POST", `${url}/api/docs/${docId}/tables`, auth, { tables: [{ id: "People", columns: [{ id: "Name", fields: { type: "Text" } }, { id: "Age", fields: { type: "Int" } }] }] });
      return { connection: { url, apiKey }, bad: { url, apiKey: "wrong" } };
    },
    async cases(call) {
      const t = { docId, table: "People" };
      same("the ids", (await call("two", "grist/add-records@1", { ...t, records: [{ Name: "Ada", Age: 36 }, { Name: "Bob", Age: 20 }] })).ids, [1, 2]);
      await call("one of each", "grist/upsert-records@1", { ...t, records: [{ key: { Name: "Ada" }, fields: { Age: 37 } }, { key: { Name: "Cy" }, fields: { Age: 1 } }] });
      const list = await call("sorted, two", "grist/list-records@1", { ...t, sort: "-Age", limit: 2 });
      same("the oldest", list.records.map((r: any) => [r.id, r.fields.Name, r.fields.Age]), [[1, "Ada", 37], [2, "Bob", 20]]);
      same("a filter", (await call("two names", "grist/list-records@1", { ...t, filter: { Name: ["Cy", "Bob"] } })).records.length, 2);
      same("SQL", (await call("an argument", "grist/query@1", { docId, sql: "SELECT Name FROM People WHERE Age > ? ORDER BY Name", args: [10] })).rows, [{ Name: "Ada" }, { Name: "Bob" }]);
      await call("no such column", "grist/add-records@1", { ...t, records: [{ Nope: 1 }] }, { fails: "invalid_input" });
      await call("no such table", "grist/list-records@1", { docId, table: "Nope" }, { fails: "not_found" });
      await call("no such document", "grist/list-records@1", { docId: "nope", table: "People" }, { fails: "not_found" });
      await call("a wrong key", "grist/list-records@1", t, { fails: "unauthorized", on: "bad" });
    },
  },

  ghost: {
    connector: "ghost",
    async up(kit) {
      const url = "http://localhost:18112";
      await kit.start("ghost", "ghost:6-alpine", { ports: ["18112:2368"], env: { url, NODE_ENV: "development", server__host: "0.0.0.0", database__client: "sqlite3", database__connection__filename: "/var/lib/ghost/content/data/live.db", security__staffDeviceVerification: "false" } });
      const user = { name: "Live", email: "live@example.com", password: PASSWORD, blogTitle: "Live" };
      const headers = { origin: url, "accept-version": "v6.0" };
      await kit.until(() => kit.json("POST", `${url}/ghost/api/admin/authentication/setup/`, headers, { setup: [user] }));
      const session = await fetch(`${url}/ghost/api/admin/session/`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ username: user.email, password: PASSWORD }) });
      if (!session.ok) throw new Error(`no session: HTTP ${session.status} ${await session.text()}`);
      const cookie = session.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
      const made = await kit.json("POST", `${url}/ghost/api/admin/integrations/?include=api_keys`, { ...headers, cookie }, { integrations: [{ name: "live" }] });
      const key = made.integrations[0].api_keys.find((k: any) => k.type === "admin");
      return { connection: { url, adminKey: key.secret.includes(":") ? key.secret : `${key.id}:${key.secret}` }, bad: { url, adminKey: `${"0".repeat(24)}:${"0".repeat(64)}` } };
    },
    async cases(call) {
      const { post } = await call("published", "ghost/create-post@1", { title: "Olá", html: "<p>oi <b>mundo</b></p>", status: "published", tags: ["Novidades"], slug: "ola", excerpt: "Um oi" });
      same("the post", [post.title, post.slug, post.status], ["Olá", "ola", "published"]);
      same("a scheduled one", (await call("later", "ghost/create-post@1", { title: "Depois", html: "<p>x</p>", status: "scheduled", publishAt: "2090-01-01T10:00:00.000Z" })).post.status, "scheduled");
      await call("a draft", "ghost/create-post@1", { title: "Rascunho", html: "<p>x</p>" });
      const list = await call("by tag", "ghost/list-posts@1", { filter: "tag:novidades" });
      same("the list", [list.posts.map((p: any) => p.id), list.total, list.more], [[post.id], 1, false]);
      same("a page", (await call("one at a time", "ghost/list-posts@1", { limit: 1, page: 1 })).more, true);
      await call("with labels", "ghost/create-member@1", { email: "ada@example.com", name: "Ada", labels: ["VIP"], note: "oi" });
      await call("the same address", "ghost/create-member@1", { email: "ada@example.com" }, { fails: "invalid_input" });
      await call("not an address", "ghost/create-member@1", { email: "ada" }, { fails: "invalid_input" });
      await call("a filter that does not parse", "ghost/list-posts@1", { filter: "status:[" }, { fails: "invalid_input" });
      await call("a wrong key", "ghost/list-posts@1", {}, { fails: "unauthorized", on: "bad" });
    },
  },

  matrix: {
    connector: "matrix",
    async up(kit) {
      const url = "http://localhost:18113";
      await kit.start("synapse", "matrixdotorg/synapse:latest", { ports: ["18113:8008"], env: { SYNAPSE_SERVER_NAME: "live", SYNAPSE_REPORT_STATS: "no" }, flags: ["--entrypoint", "sh"], args: ["-c", "mkdir -p /data && /start.py generate && sed -i 's/port: 8008/port: 8008\\n    bind_addresses: [0.0.0.0]/' /data/homeserver.yaml && exec /start.py"] });
      await kit.until(() => kit.json("GET", `${url}/_matrix/client/versions`, {}));
      await kit.exec("synapse", ["register_new_matrix_user", "-u", "bot", "-p", PASSWORD, "-a", "-c", "/data/homeserver.yaml", "http://localhost:8008"]);
      const { access_token: accessToken } = await kit.json("POST", `${url}/_matrix/client/v3/login`, {}, { type: "m.login.password", identifier: { type: "m.id.user", user: "bot" }, password: PASSWORD });
      roomId = (await kit.json("POST", `${url}/_matrix/client/v3/createRoom`, { authorization: `Bearer ${accessToken}` }, { room_alias_name: "loja", preset: "public_chat" })).room_id;
      return { connection: { url, accessToken }, bad: { url, accessToken: "wrong" } };
    },
    async cases(call) {
      same("by its name", await call("a room it is in", "matrix/join-room@1", { room: "#loja:live" }), { roomId });
      const first = await call("a text", "matrix/send-message@1", { channel: roomId, text: "Oi" });
      await call("with HTML, in a thread", "matrix/send-message@1", { channel: roomId, text: "Oi", html: "<b>Oi</b>", threadId: first.id });
      const page = await call("the newest", "matrix/list-messages@1", { room: roomId, limit: 1 });
      same("the page", page.messages.map((m: any) => [m.text, m.sender]), [["Oi", "@bot:live"]]);
      same("the page before", (await call("the next page", "matrix/list-messages@1", { room: roomId, limit: 1, from: page.next })).messages[0].id, first.id);
      await call("a room it is not in", "matrix/send-message@1", { channel: "!nope:live", text: "x" }, { fails: "forbidden" });
      await call("no such room", "matrix/join-room@1", { room: "#nope:live" }, { fails: "not_found" });
      await call("a wrong token", "matrix/send-message@1", { channel: roomId, text: "x" }, { fails: "unauthorized", on: "bad" });
    },
  },

  gotify: {
    connector: "gotify",
    async up(kit) {
      const url = "http://localhost:18114";
      await kit.start("gotify", "gotify/server:latest", { ports: ["18114:80"], env: { GOTIFY_DEFAULTUSER_PASS: PASSWORD } });
      gotify = { authorization: `Basic ${btoa(`admin:${PASSWORD}`)}` };
      const app = await kit.until(() => kit.json("POST", `${url}/application`, gotify, { name: "live" }));
      return { connection: { url, appToken: app.token }, bad: { url, appToken: "wrong" } };
    },
    async cases(call, kit) {
      const { id } = await call("Markdown and a link", "gotify/send-notification@1", { title: "Pedido", message: "**#42** pago", priority: 8, markdown: true, openUrl: "https://example.com/42" });
      const { messages } = await kit.json("GET", "http://localhost:18114/message", gotify);
      same("what arrived", [String(messages[0].id), messages[0].title, messages[0].priority, messages[0].extras], [id, "Pedido", 8, { "client::display": { contentType: "text/markdown" }, "client::notification": { click: { url: "https://example.com/42" } } }]);
      await call("only a text", "gotify/send-notification@1", { message: "oi" });
      await call("a wrong token", "gotify/send-notification@1", { message: "x" }, { fails: "unauthorized", on: "bad" });
    },
  },

  searxng: {
    connector: "searxng",
    async up(kit) {
      // One engine only, on this machine: no search leaves it.
      results = Bun.serve({ port: 0, hostname: "0.0.0.0", fetch: (req) => {
        const q = new URL(req.url).searchParams.get("q");
        return Response.json({ items: q === "nada" ? [] : [{ url: "https://example.com/1", title: `Sobre ${q}`, text: "Um resultado" }] });
      } });
      const settings = { use_default_settings: { engines: { keep_only: [] } }, server: { secret_key: PASSWORD, limiter: false }, search: { formats: ["html", "json"] }, engines: [{ name: "live", engine: "json_engine", shortcut: "live", categories: "general", search_url: `http://${await kit.gateway()}:${results.port}/?q={query}`, results_query: "items", url_query: "url", title_query: "title", content_query: "text", enable_http: true, disabled: false }] };
      await kit.start("searxng", "searxng/searxng:latest", { ports: ["18115:8080"], env: { SETTINGS: JSON.stringify(settings), GRANIAN_HOST: "0.0.0.0" }, flags: ["--entrypoint", "sh"], args: ["-c", 'printf %s "$SETTINGS" > /etc/searxng/settings.yml && exec /usr/local/searxng/entrypoint.sh'] });
      const url = "http://localhost:18115";
      await kit.until(() => fetch(`${url}/healthz`).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); }));
      return { connection: { url } };
    },
    async cases(call) {
      try {
        const found = await call("words", "searxng/search@1", { query: "café e pão", language: "pt-BR", safeSearch: 1, page: 1 });
        same("the results", found.results.map((r: any) => [r.title, r.url, r.engine]), [["Sobre café e pão", "https://example.com/1", "live"]]);
        same("nothing found", (await call("nothing", "searxng/search@1", { query: "nada" })).results, []);
        await call("a time range", "searxng/search@1", { query: "x", timeRange: "month", engines: "live" });
      } finally {
        results?.stop(true);
      }
    },
  },

  gotenberg: {
    connector: "gotenberg",
    async up(kit) {
      const url = "http://localhost:18116";
      await kit.start("gotenberg", "gotenberg/gotenberg:8", { ports: ["18116:3000"], env: { GOTENBERG_API_BASIC_AUTH_USERNAME: "live", GOTENBERG_API_BASIC_AUTH_PASSWORD: PASSWORD }, args: ["gotenberg", "--api-enable-basic-auth"] });
      await kit.until(() => fetch(`${url}/health`).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); }));
      return { connection: { url, username: "live", password: PASSWORD }, bad: { url, username: "live", password: "wrong" } };
    },
    async cases(call) {
      const page = '<html><body><h1>Ação</h1><img src="a.png"><div style="page-break-before:always">2</div></body></html>';
      const pdf = await call("two pages, a header and an image", "gotenberg/html-to-pdf@1", { html: page, headerHtml: "<html><body><p style='font-size:9px'>Loja</p></body></html>", assets: [{ filename: "a.png", contentBase64: PNG, contentType: "image/png" }], paper: "A4", printBackground: true, marginTop: 1 });
      same("a PDF", [Buffer.from(pdf.contentBase64, "base64").subarray(0, 5).toString(), pdf.pageCount ?? 2], ["%PDF-", 2]);
      await call("one page of them", "gotenberg/html-to-pdf@1", { html: page, pageRanges: "1", landscape: true, scale: 0.8 });
      await call("a page range that is none", "gotenberg/html-to-pdf@1", { html: page, pageRanges: "x" }, { fails: "invalid_input" });
      await call("a wrong password", "gotenberg/html-to-pdf@1", { html: page }, { fails: "unauthorized", on: "bad" });
    },
  },

  nextcloud: {
    connector: "nextcloud",
    async up(kit) {
      const url = "http://localhost:18117";
      await kit.start("nextcloud", "nextcloud:32-apache", { ports: ["18117:80"], env: { SQLITE_DATABASE: "live", NEXTCLOUD_ADMIN_USER: "admin", NEXTCLOUD_ADMIN_PASSWORD: PASSWORD, NEXTCLOUD_TRUSTED_DOMAINS: "localhost" } });
      await kit.until(async () => {
        const { installed } = await kit.json("GET", `${url}/status.php`, {});
        if (!installed) throw new Error("still installing");
      }, 180);
      return { connection: { url, username: "admin", password: PASSWORD }, bad: { url, username: "admin", password: "wrong" } };
    },
    async cases(call) {
      await call("folders on the way", "nextcloud/upload-file@1", { path: "Clientes/Ação & cia/nota 1.txt", text: "olá", createFolders: true });
      same("the file", await call("a text", "nextcloud/download-file@1", { path: "Clientes/Ação & cia/nota 1.txt" }), { contentBase64: base64("olá"), contentType: "text/plain;charset=UTF-8", bytes: 4 });
      await call("an image", "nextcloud/upload-file@1", { path: "Clientes/a.png", contentBase64: PNG, contentType: "image/png" });
      await call("a folder", "nextcloud/create-folder@1", { path: "Clientes/Nova" });
      await call("the same folder", "nextcloud/create-folder@1", { path: "Clientes/Nova" }, { fails: "conflict" });
      const { items } = await call("what is inside", "nextcloud/list-folder@1", { path: "Clientes" });
      same("the folder", items.map((x: any) => [x.name, x.folder]).sort(), [["Ação & cia", true], ["Nova", true], ["a.png", false]]);
      const link = await call("a link with a password", "nextcloud/share@1", { path: "Clientes/a.png", password: PASSWORD, expiresOn: "2090-01-01" });
      if (!link.url?.startsWith("http")) throw new Error(`no address in ${JSON.stringify(link)}`);
      await call("somebody who does not exist", "nextcloud/share@1", { path: "Clientes/a.png", with: "user", recipient: "nobody" }, { fails: "not_found" });
      same("deleted", await call("a file", "nextcloud/delete-file@1", { path: "Clientes/a.png" }), { deleted: true });
      await call("the same file", "nextcloud/delete-file@1", { path: "Clientes/a.png" }, { fails: "not_found" });
      await call("no such file", "nextcloud/download-file@1", { path: "nope.txt" }, { fails: "not_found" });
      await call("no such folder", "nextcloud/upload-file@1", { path: "nope/x.txt", text: "x" }, { fails: "not_found" });
      await call("a wrong password", "nextcloud/list-folder@1", {}, { fails: "unauthorized", on: "bad" });
    },
  },

  rocketchat: {
    connector: "rocketchat",
    async up(kit) {
      const url = "http://localhost:18118";
      await kit.start("mongo", "mongo:8", { args: ["--replSet", "rs0", "--oplogSize", "128"] });
      await kit.until(() => kit.exec("mongo", ["mongosh", "--quiet", "--eval", "try { rs.status().ok } catch { rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: 'mongo:27017' }] }).ok }"]));
      // From 7 on, a new server takes no messages until it is registered with Rocket.Chat.
      await kit.start("rocket", "rocketchat/rocket.chat:6.13.1", { ports: ["18118:3000"], env: { ROOT_URL: url, MONGO_URL: "mongodb://mongo:27017/rocketchat?replicaSet=rs0", ADMIN_USERNAME: "live", ADMIN_PASS: PASSWORD, ADMIN_EMAIL: "live@example.com", OVERWRITE_SETTING_Show_Setup_Wizard: "completed" } });
      const { data } = await kit.until(() => kit.json("POST", `${url}/api/v1/login`, {}, { user: "live", password: PASSWORD }), 180);
      return { connection: { url, authToken: data.authToken, userId: data.userId }, bad: { url, authToken: "wrong", userId: data.userId } };
    },
    async cases(call) {
      const list = await call("the first", "rocketchat/list-channels@1", { limit: 1 });
      same("the general channel", [list.channels[0].name, list.total], ["general", 1]);
      const sent = await call("by name, with an attachment", "rocketchat/send-message@1", { channel: "#general", text: "Oi", emoji: ":tada:", attachments: [{ title: "Pedido", text: "42" }] });
      await call("in its thread, by id", "rocketchat/send-message@1", { channel: sent.roomId, text: "resposta", threadId: sent.id });
      await call("an emoji", "rocketchat/react@1", { messageId: sent.id, emoji: ":thumbsup:" });
      await call("no such channel", "rocketchat/send-message@1", { channel: "#nope", text: "x" }, { fails: "not_found" });
      await call("a wrong token", "rocketchat/list-channels@1", {}, { fails: "unauthorized", on: "bad" });
    },
  },
};
