// The real services: how each starts in Docker, and the calls every node of its connector makes on it.
import type { Fields, Kit, Service } from "./live";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const PASSWORD = `Live-${crypto.randomUUID()}`;
const same = (what: string, got: unknown, want: unknown) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${what}: wanted ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
};

// A server on this machine that keeps the webhooks a container delivers.
function inbox() {
  const got: { headers: Headers; body: string }[] = [];
  const server = Bun.serve({ port: 0, hostname: "0.0.0.0", fetch: async (req) => (got.push({ headers: req.headers, body: await req.text() }), new Response("ok")) });
  return { port: server.port, got, stop: () => server.stop(true) };
}
const delivered = (kit: Kit, box: ReturnType<typeof inbox>, header: string, value: string, seconds = 60) =>
  kit.until(async () => {
    const hook = box.got.find((h) => h.headers.get(header) === value);
    if (!hook) throw new Error(`no ${value} webhook arrived`);
    return hook;
  }, seconds);

const WP = "http://localhost:18081";
// HTTPS on: WooCommerce takes its keys as Basic auth over TLS only.
async function wordpress(kit: Kit): Promise<string> {
  await kit.start("db", "mariadb:11", { env: { MARIADB_ROOT_PASSWORD: "live", MARIADB_DATABASE: "wp" } });
  await kit.until(() => kit.exec("db", ["healthcheck.sh", "--connect", "--innodb_initialized"]));
  await kit.start("wp", "wordpress:7-apache", {
    ports: ["18081:80"], flags: ["--add-host", "host.docker.internal:host-gateway"],
    env: { WORDPRESS_DB_HOST: "db", WORDPRESS_DB_USER: "root", WORDPRESS_DB_PASSWORD: "live", WORDPRESS_DB_NAME: "wp", WORDPRESS_CONFIG_EXTRA: "$_SERVER['HTTPS'] = 'on';" },
  });
  await kit.until(() => php(kit, "echo 1;", true));
  return php(kit, `
    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    add_filter('pre_wp_mail', '__return_true');
    wp_install('Live', 'admin', 'admin@example.com', true, '', '${PASSWORD}');
    update_option('siteurl', '${WP}'); update_option('home', '${WP}');
    $wp_rewrite->set_permalink_structure('/%postname%/'); $wp_rewrite->flush_rules(true);
    echo WP_Application_Passwords::create_new_application_password(1, ['name' => 'live'])[0];`, true);
}
const php = (kit: Kit, code: string, installing = false) =>
  kit.exec("wp", ["php"], `<?php ${installing ? "define('WP_INSTALLING', true); " : ""}$_SERVER['HTTP_HOST'] = 'localhost:18081'; require '/var/www/html/wp-load.php'; global $wp_rewrite, $wpdb; ${code}`);

export const SERVICES: Record<string, Service> = {
  wordpress: {
    connector: "wordpress",
    async up(kit) {
      const appPassword = await wordpress(kit);
      return { connection: { siteUrl: WP, user: "admin", appPassword }, bad: { siteUrl: WP, user: "admin", appPassword: "wrong" } };
    },
    async cases(call) {
      const media = await call("a UTF-8 name", "wordpress/upload-media@1", { fileName: "ação 1.png", contentType: "image/png", contentBase64: PNG, altText: "um ponto" });
      const post = await call("published", "wordpress/create-post@1", { title: "Olá", content: "<p>oi</p>", status: "publish", slug: "ola", categoryIds: [1], featuredMediaId: media?.id });
      await call("a page", "wordpress/create-post@1", { title: "Page", type: "pages" });
      await call("scheduled", "wordpress/create-post@1", { title: "Later", status: "future", date: "2090-01-01T10:00:00" });
      await call("title", "wordpress/update-post@1", { postId: post.id, title: "New" });
      const list = await call("newest first", "wordpress/list-posts@1", { limit: 1 });
      same("the newest post", [list.posts[0].title, list.total], ["New", 2]);
      await call("any status", "wordpress/list-posts@1", { status: "any", search: "Later" });
      await call("a page past the end", "wordpress/list-posts@1", { page: 99 }, { fails: "invalid_input" });
      await call("no such post", "wordpress/update-post@1", { postId: 99999, title: "x" }, { fails: "not_found" });
      await call("a wrong password", "wordpress/create-post@1", { title: "x" }, { fails: "unauthorized", on: "bad" });
    },
  },

  woocommerce: {
    connector: "woocommerce",
    async up(kit) {
      await wordpress(kit);
      const zip = new Uint8Array(await (await fetch("https://downloads.wordpress.org/plugin/woocommerce.latest-stable.zip")).arrayBuffer());
      await kit.exec("wp", ["sh", "-c", "base64 -d > /tmp/woo.zip"], Buffer.from(zip).toString("base64"));
      await kit.exec("wp", ["php"], `<?php $z = new ZipArchive; $z->open('/tmp/woo.zip'); $z->extractTo('/var/www/html/wp-content/plugins');`);
      // WordPress calls no private address by itself; the webhook of this test goes to one.
      await kit.exec("wp", ["sh", "-c", "mkdir -p /var/www/html/wp-content/mu-plugins; cat > /var/www/html/wp-content/mu-plugins/live.php"],
        `<?php add_filter('http_request_args', function ($a) { $a['reject_unsafe_urls'] = false; return $a; }); add_filter('woocommerce_webhook_deliver_async', '__return_false');`);
      await php(kit, `require_once ABSPATH . 'wp-admin/includes/plugin.php'; $e = activate_plugin('woocommerce/woocommerce.php'); if (is_wp_error($e)) { fwrite(STDERR, $e->get_error_message()); exit(1); }`);
      await php(kit, "WC_Install::install();");
      const [consumerKey, consumerSecret] = (await php(kit, `
        $k = 'ck_' . wc_rand_hash(); $s = 'cs_' . wc_rand_hash();
        $wpdb->insert($wpdb->prefix . 'woocommerce_api_keys', ['user_id' => 1, 'description' => 'live', 'permissions' => 'read_write', 'consumer_key' => wc_api_hash($k), 'consumer_secret' => $s, 'truncated_key' => substr($k, -7)]);
        echo "$k $s";`)).trim().split(" ") as [string, string];
      const connection: Fields = { siteUrl: WP, consumerKey, consumerSecret, webhookSecret: PASSWORD };
      woo = { authorization: `Basic ${btoa(`${consumerKey}:${consumerSecret}`)}` };
      return { connection, bad: { ...connection, consumerKey: "ck_wrong" } };
    },
    async cases(call, kit) {
      const box = inbox();
      try {
        await kit.json("POST", `${WP}/wp-json/wc/v3/webhooks`, woo, { name: "live", topic: "order.updated", delivery_url: `http://${await kit.gateway()}:${box.port}/`, secret: PASSWORD, status: "active" });
        const product = await call("with stock", "woocommerce/create-product@1", { name: "Camiseta", sku: "C-1", price: "19.90", stock: 5, status: "publish" });
        await call("a taken sku", "woocommerce/create-product@1", { name: "Outra", sku: "C-1" }, { fails: "invalid_input" });
        await call("price and stock", "woocommerce/update-product@1", { productId: product.id, price: "25.00", salePrice: "20.00", stock: 9 });
        await call("no such product", "woocommerce/update-product@1", { productId: 99999, price: "1" }, { fails: "not_found" });
        const order = await kit.json("POST", `${WP}/wp-json/wc/v3/orders`, woo, { billing: { email: "ada@example.com" }, line_items: [{ product_id: product.id, quantity: 2 }], set_paid: true });
        const list = await call("by status", "woocommerce/list-orders@1", { status: "processing", search: "ada@example.com" });
        same("the order", [list.orders[0].id, list.orders[0].total, list.orders[0].items[0].sku], [order.id, "40.00", "C-1"]);
        await call("status and meta", "woocommerce/update-order@1", { orderId: order.id, status: "completed", meta: { track: "BR1" } });
        await call("no such status", "woocommerce/update-order@1", { orderId: order.id, status: "nope" }, { fails: "invalid_input" });
        await call("no such order", "woocommerce/update-order@1", { orderId: 99999, status: "completed" }, { fails: "not_found" });
        await call("a wrong key", "woocommerce/list-orders@1", {}, { fails: "unauthorized", on: "bad" });
        const hook = await delivered(kit, box, "x-wc-webhook-topic", "order.updated");
        const signature = hook.headers.get("x-wc-webhook-signature")!;
        await call("a real delivery", "woocommerce/verify-webhook@1", { signature, body: hook.body });
        await call("a changed body", "woocommerce/verify-webhook@1", { signature, body: `${hook.body} ` }, { fails: "invalid_signature" });
      } finally {
        box.stop();
      }
    },
  },

  nocodb: {
    connector: "nocodb",
    async up(kit) {
      const url = "http://localhost:18080";
      await kit.start("nocodb", "nocodb/nocodb:latest", { ports: ["18080:8080"] });
      const { token } = await kit.until(() => kit.json("POST", `${url}/api/v1/auth/user/signup`, {}, { email: "live@example.com", password: PASSWORD }));
      const auth = { "xc-auth": token };
      const base = await kit.json("POST", `${url}/api/v1/db/meta/projects`, auth, { title: "live" });
      const table = await kit.json("POST", `${url}/api/v1/db/meta/projects/${base.id}/tables`, auth, {
        title: "People", table_name: "people",
        columns: [{ title: "Id", column_name: "id", uidt: "ID" }, { title: "Name", column_name: "name", uidt: "SingleLineText", pv: true }, { title: "Age", column_name: "age", uidt: "Number" }],
      });
      nocodbTable = { baseId: base.id, tableId: table.id };
      const key = await kit.json("POST", `${url}/api/v1/tokens`, auth, { description: "live" });
      return { connection: { apiBase: url, token: key.token }, bad: { apiBase: url, token: "wrong" } };
    },
    async cases(call) {
      const t = nocodbTable;
      const made = await call("two", "nocodb/create-records@1", { ...t, records: [{ Name: "Ada", Age: 36 }, { Name: "Bob", Age: 20 }] });
      const first = await call("filter, fields, sort and page", "nocodb/list-records@1", { ...t, where: "(Age,gt,10)", fields: ["Name"], sort: [{ field: "Age", direction: "desc" }], pageSize: 1 });
      same("the first page", first, { more: true, records: [{ fields: { Name: "Ada" }, id: "1" }] });
      await call("by id", "nocodb/update-records@1", { ...t, records: [{ id: made.records[0].id, fields: { Age: 37 } }] });
      const upsert = await call("one of each", "nocodb/upsert-records@1", { ...t, records: [{ Name: "Ada", Age: 40 }, { Name: "Cy", Age: 1 }], mergeOn: ["Name"] });
      same("the upserted ids", upsert.records.map((r: any) => r.id), ["1", "3"]);
      await call("an unknown filter field", "nocodb/list-records@1", { ...t, where: "(Nope,eq,1)" }, { fails: "invalid_input" });
      await call("no such record", "nocodb/update-records@1", { ...t, records: [{ id: "999", fields: { Age: 1 } }] }, { fails: "not_found" });
      await call("a wrong token", "nocodb/list-records@1", t, { fails: "unauthorized", on: "bad" });
    },
  },

  baserow: {
    connector: "baserow",
    async up(kit) {
      const url = "http://localhost:18082";
      await kit.start("baserow", "baserow/baserow:latest", { ports: ["18082:80"], env: { BASEROW_PUBLIC_URL: url, DISABLE_VOLUME_CHECK: "yes" } });
      const user = await kit.until(() => kit.json("POST", `${url}/api/user/`, {}, { name: "Live", email: "live@example.com", password: PASSWORD, authenticate: true }), 600);
      const auth = { authorization: `JWT ${user.access_token}` };
      const workspace = await kit.json("POST", `${url}/api/workspaces/`, auth, { name: "live" });
      const db = await kit.json("POST", `${url}/api/applications/workspace/${workspace.id}/`, auth, { name: "live", type: "database" });
      const table = await kit.json("POST", `${url}/api/database/tables/database/${db.id}/`, auth, { name: "People", data: [["Name"], ["Ada"], ["Bob"]], first_row_header: true });
      await kit.json("POST", `${url}/api/database/fields/table/${table.id}/`, auth, { name: "Score", type: "number" });
      baserowTable = table.id;
      const key = await kit.json("POST", `${url}/api/database/tokens/`, auth, { name: "live", workspace: workspace.id });
      return { connection: { apiBase: url, token: key.key }, bad: { apiBase: url, token: "wrong" } };
    },
    async cases(call) {
      const tableId = baserowTable;
      const row = await call("by field name", "baserow/create-row@1", { tableId, fields: { Name: "Cy", Score: 5 } });
      const list = await call("ordered, two a page", "baserow/list-rows@1", { tableId, size: 2, orderBy: "-Name" });
      same("the page", [list.rows.map((r: any) => r.Name), list.total, list.more], [["Cy", "Bob"], 3, true]);
      const ada = await call("filtered", "baserow/list-rows@1", { tableId, filters: { filter__Name__equal: "Ada" } });
      same("the filtered rows", ada.total, 1);
      await call("a value", "baserow/update-row@1", { tableId, rowId: row.id, fields: { Score: 9 } });
      await call("text in a number", "baserow/update-row@1", { tableId, rowId: row.id, fields: { Score: "abc" } }, { fails: "invalid_input" });
      await call("the row", "baserow/delete-row@1", { tableId, rowId: row.id });
      await call("no such row", "baserow/delete-row@1", { tableId, rowId: 9999 }, { fails: "not_found" });
      await call("a wrong token", "baserow/list-rows@1", { tableId }, { fails: "unauthorized", on: "bad" });
    },
  },

  mattermost: {
    connector: "mattermost",
    async up(kit) {
      const serverUrl = "http://localhost:18065";
      await kit.start("pg", "postgres:16", { env: { POSTGRES_USER: "mm", POSTGRES_PASSWORD: "live", POSTGRES_DB: "mm" } });
      await kit.start("mattermost", "mattermost/mattermost-team-edition:latest", {
        ports: ["18065:8065"], flags: ["--restart", "on-failure"],
        env: { MM_SQLSETTINGS_DRIVERNAME: "postgres", MM_SQLSETTINGS_DATASOURCE: "postgres://mm:live@pg:5432/mm?sslmode=disable", MM_SERVICESETTINGS_SITEURL: serverUrl, MM_SERVICESETTINGS_ENABLELOCALMODE: "true", MM_SERVICESETTINGS_ENABLEUSERACCESSTOKENS: "true" },
      });
      const mmctl = (...args: string[]) => kit.exec("mattermost", ["mmctl", "--local", ...args]);
      await kit.until(() => mmctl("system", "status"));
      await mmctl("user", "create", "--email", "live@example.com", "--username", "live", "--password", PASSWORD, "--system-admin");
      await mmctl("team", "create", "--name", "live", "--display-name", "Live");
      await mmctl("team", "users", "add", "live", "live");
      const token = (await mmctl("token", "generate", "live", "live")).split(":")[0]!.trim();
      return { connection: { serverUrl, token }, bad: { serverUrl, token: "wrong" } };
    },
    async cases(call) {
      const channel = await call("by name", "mattermost/find-channel@1", { team: "live", channel: "town-square" });
      const post = await call("with an attachment", "mattermost/post-message@1", { channelId: channel.id, text: "Deploy **done**", attachments: [{ title: "Site", color: "#00ff00" }] });
      await call("in the thread", "mattermost/post-message@1", { channelId: channel.id, text: "Thanks", threadId: post.id });
      await call("the text", "mattermost/update-message@1", { messageId: post.id, text: "Edited" });
      await call("no such channel", "mattermost/find-channel@1", { team: "live", channel: "nope" }, { fails: "not_found" });
      await call("no such channel id", "mattermost/post-message@1", { channelId: "nope", text: "x" }, { fails: "forbidden" });
      await call("a wrong token", "mattermost/find-channel@1", { team: "live", channel: "town-square" }, { fails: "unauthorized", on: "bad" });
    },
  },

  odoo: {
    connector: "odoo",
    async up(kit) {
      const url = "http://localhost:18069";
      await kit.start("pg", "postgres:16", { env: { POSTGRES_USER: "odoo", POSTGRES_PASSWORD: "live", POSTGRES_DB: "postgres" } });
      await kit.until(() => kit.exec("pg", ["pg_isready", "-h", "127.0.0.1"]));
      await kit.start("odoo", "odoo:19", { ports: ["18069:8069"], env: { HOST: "pg", USER: "odoo", PASSWORD: "live" }, args: ["odoo", "-d", "live", "-i", "crm", "--without-demo=all"] });
      await kit.until(async () => {
        const res = await fetch(`${url}/web/login`);
        if (!res.ok) throw new Error(`Odoo is not up: HTTP ${res.status}`);
      }, 300);
      const out = await kit.exec("odoo", ["odoo", "shell", "-d", "live", "--db_host", "pg", "--db_user", "odoo", "--db_password", "live", "--no-http"],
        `import datetime\nadmin = env.ref('base.user_admin')\nprint('KEY', env['res.users.apikeys'].with_user(admin)._generate('rpc', 'live', datetime.datetime.now() + datetime.timedelta(days=1)))\nenv.cr.commit()\n`);
      const apiKey = /KEY (\w+)/.exec(out)![1]!;
      return { connection: { url, database: "live", apiKey }, bad: { url, database: "live", apiKey: "wrong" } };
    },
    async cases(call) {
      const model = "res.partner";
      const made = await call("two", "odoo/create-records@1", { model, records: [{ name: "Ada", email: "ada@example.com" }, { name: "Bob" }] });
      await call("a write", "odoo/update-records@1", { model, ids: made.ids, values: { phone: "123" } });
      const found = await call("a domain", "odoo/search-records@1", { model, domain: ["|", ["email", "=", "ada@example.com"], ["name", "=", "Bob"]], fields: ["name", "phone"], order: "name" });
      same("the records", found.records.map((r: any) => [r.name, r.phone]), [["Ada", "123"], ["Bob", "123"]]);
      await call("no such field, reading", "odoo/search-records@1", { model, fields: ["nope"] }, { fails: "invalid_input" });
      await call("no such field, writing", "odoo/create-records@1", { model, records: [{ nope: 1 }] }, { fails: "invalid_input" });
      await call("a required value missing", "odoo/create-records@1", { model: "crm.lead", records: [{}] }, { fails: "invalid_input" });
      await call("no such model", "odoo/search-records@1", { model: "x.nope", fields: ["name"] }, { fails: "not_found" });
      await call("no such record", "odoo/update-records@1", { model, ids: [999999], values: { phone: "1" } }, { fails: "not_found" });
      await call("a wrong key", "odoo/search-records@1", { model, fields: ["name"] }, { fails: "unauthorized", on: "bad" });
    },
  },

  gitlab: {
    connector: "gitlab",
    async up(kit) {
      const url = "http://localhost:18929";
      await kit.start("gitlab", "gitlab/gitlab-ce:latest", {
        ports: ["18929:18929"], flags: ["--shm-size", "256m"],
        env: { GITLAB_OMNIBUS_CONFIG: `external_url '${url}'; puma['worker_processes'] = 0; sidekiq['concurrency'] = 5; prometheus_monitoring['enable'] = false; gitlab_kas['enable'] = false` },
      });
      await kit.until(async () => {
        const res = await fetch(`${url}/users/sign_in`);
        if (!res.ok) throw new Error(`GitLab is not up: HTTP ${res.status}`);
      }, 900);
      const out = await kit.exec("gitlab", ["gitlab-rails", "runner", `ApplicationSetting.current.update!(allow_local_requests_from_web_hooks_and_services: true); puts "KEY " + User.find_by_username("root").personal_access_tokens.create!(scopes: ["api"], name: "live", expires_at: 2.days.from_now).token`]);
      const token = /KEY (\S+)/.exec(out)![1]!;
      gitlab = { url: `${url}/api/v4`, auth: { "private-token": token } };
      await kit.json("POST", `${gitlab.url}/projects`, gitlab.auth, { name: "live", initialize_with_readme: true });
      await kit.json("POST", `${gitlab.url}/projects/root%2Flive/repository/files/.gitlab-ci.yml`, gitlab.auth, { branch: "main", content: 'job:\n  script: ["echo ok"]\n', commit_message: "ci" });
      return { connection: { apiBase: url, token, webhookSecret: PASSWORD }, bad: { apiBase: url, token: "wrong" } };
    },
    async cases(call, kit) {
      const project = "root/live";
      const box = inbox();
      try {
        await kit.json("POST", `${gitlab.url}/projects/root%2Flive/hooks`, gitlab.auth, { url: `http://${await kit.gateway()}:${box.port}/`, token: PASSWORD, issues_events: true, push_events: false });
        const issue = await call("every field", "gitlab/create-issue@1", { project, title: "Bug", description: "d", labels: ["a", "b"], assigneeIds: [1], dueDate: "2090-01-01" });
        await call("on the issue", "gitlab/add-comment@1", { project, iid: issue.iid, body: "oi" });
        await call("with a variable", "gitlab/run-pipeline@1", { project, ref: "main", variables: { X: "1" } });
        await call("no such branch", "gitlab/run-pipeline@1", { project, ref: "nope" }, { fails: "invalid_input" });
        await call("no such project", "gitlab/create-issue@1", { project: "root/nope", title: "x" }, { fails: "not_found" });
        await call("no such issue", "gitlab/add-comment@1", { project, iid: 999, body: "x" }, { fails: "not_found" });
        await call("a wrong token", "gitlab/create-issue@1", { project, title: "x" }, { fails: "unauthorized", on: "bad" });
        // GitLab drops a webhook to a private address until its cached settings allow one, about a minute: open another issue.
        const hook = await kit.until(async () => {
          await kit.json("POST", `${gitlab.url}/projects/root%2Flive/issues`, gitlab.auth, { title: "For the webhook" });
          return delivered(kit, box, "x-gitlab-event", "Issue Hook", 10);
        });
        const event = await call("a real delivery", "gitlab/verify-webhook@1", { token: hook.headers.get("x-gitlab-token"), body: hook.body });
        same("the event's kind", event.kind, "issue");
        await call("another token", "gitlab/verify-webhook@1", { token: "x", body: hook.body }, { fails: "invalid_signature" });
      } finally {
        box.stop();
      }
    },
  },

  // The models need registry.ollama.ai. Behind a proxy with its own CA, set HTTPS_PROXY and LIVE_CA=<bundle>.
  ollama: {
    connector: "ollama",
    async up(kit) {
      const { HTTPS_PROXY, LIVE_CA } = Bun.env;
      await kit.start("ollama", "ollama/ollama:latest", {
        ports: ["18434:11434"], env: HTTPS_PROXY ? { HTTPS_PROXY: HTTPS_PROXY.replace(/127\.0\.0\.1|localhost/, "host.docker.internal") } : {},
        flags: ["--add-host", "host.docker.internal:host-gateway", ...(LIVE_CA ? ["-v", `${LIVE_CA}:/etc/ssl/certs/ca-certificates.crt:ro`] : [])],
      });
      await kit.until(() => kit.exec("ollama", ["ollama", "list"]));
      for (const model of ["qwen3:0.6b", "all-minilm"]) await kit.exec("ollama", ["ollama", "pull", model]);
      return { connection: { apiBase: "http://localhost:18434" } };
    },
    async cases(call) {
      const model = "qwen3:0.6b";
      const tools = [{ name: "get_weather", description: "Weather of a city", inputSchema: { type: "object", properties: { city: { type: "string" } }, required: ["city"] } }];
      await call("a reply", "ollama/chat@1", { model, temperature: 0, messages: [{ role: "user", content: "Say hi. /no_think" }] });
      const person = await call("a schema", "ollama/chat@1", {
        model, temperature: 0, messages: [{ role: "user", content: "Ada is 36 years old. /no_think" }],
        schema: { type: "object", properties: { name: { type: "string" }, age: { type: "integer" } }, required: ["name", "age"] },
      });
      same("the reply's fields", Object.keys(person.json ?? {}).sort(), ["age", "name"]);
      const messages = [{ role: "user", content: "What is the weather in Lisbon? Use the tool. /no_think" }];
      const asked = await call("a tool call", "ollama/chat@1", { model, temperature: 0, messages, tools });
      if (!asked.toolCalls) throw new Error("the model called no tool");
      await call("the tool's answer", "ollama/chat@1", { model, temperature: 0, tools, messages: [...messages, asked.message, { role: "tool", toolCallId: asked.toolCalls[0].id, content: { tempC: 21 } }] });
      const cut = await call("cut by maxTokens", "ollama/chat@1", { model, maxTokens: 5, messages: [{ role: "user", content: "Count to 100" }] });
      same("the stop reason", cut.stopReason, "max_tokens");
      const vectors = await call("eight dimensions", "ollama/embed@1", { model: "all-minilm", inputs: ["oi", "olá"], dimensions: 8 });
      same("the vectors", vectors.vectors.map((v: number[]) => v.length), [8, 8]);
      await call("no such model", "ollama/chat@1", { model: "nope", messages: [{ role: "user", content: "x" }] }, { fails: "not_found" });
    },
  },
};

// What `up` found and `cases` needs; one service runs at a time.
let woo: Fields = {};
let nocodbTable: { baseId: string; tableId: string } = { baseId: "", tableId: "" };
let baserowTable = 0;
let gitlab: { url: string; auth: Fields } = { url: "", auth: {} };
