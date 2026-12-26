// Hosted services, on test accounts: Stripe Projects created most of them (`stripe projects add <service>`), a person groq's and
// telegram's. Their keys come from the environment, under the names `stripe projects env --pull` writes:
// bun --env-file=<its .env> live/live.ts resend. A service whose keys are missing is skipped when no name is given.
// Free plans only, so each run makes few calls.
import type { Call, Fields, Kit, Service } from "./live";
import { PNG, same } from "./values";

const env = (name: string) => Bun.env[name] ?? "";
const run = Date.now().toString(36); // keeps one run's rows, keys and users apart from the last one's
const WRONG = "wrong-key";

const ASAAS = "https://api-sandbox.asaas.com/v3";
// A CPF whose two check digits are right, and nobody's we know of.
const cpf = () => {
  const d = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10));
  for (const n of [10, 11]) {
    const rest = (d.reduce((sum, x, i) => sum + x * (n - i), 0) * 10) % 11;
    d.push(rest % 10);
  }
  return d.join("");
};
const CLERK = "https://api.clerk.com/v1";
const EMAIL = `live-${run}+clerk_test@example.com`; // Clerk's test addresses: nothing is ever sent to one
let clerk = { userId: "", sessionToken: "" }; // what `up` made and `cases` needs
let auth0User = "";
const auth0 = async (kit: Kit) => {
  const { access_token } = await kit.json("POST", `https://${env("AUTH0_DOMAIN")}/oauth/token`, {}, {
    grant_type: "client_credentials", client_id: env("AUTH0_CLIENT_ID"), client_secret: env("AUTH0_CLIENT_SECRET"), audience: `https://${env("AUTH0_DOMAIN")}/api/v2/`,
  });
  return { authorization: `Bearer ${access_token}` };
};

// The cases every llm/chat@1 node shares.
async function chat(call: Call, node: string, model: string, options: object = { temperature: 0 }) {
  const ask = { model, maxTokens: 800, ...options };
  const tools = [{ name: "get_weather", description: "Weather of a city", inputSchema: { type: "object", properties: { city: { type: "string" } }, required: ["city"] } }];
  const hi = await call("a reply", node, { ...ask, system: "Answer in one word.", messages: [{ role: "user", content: "Say hi." }] });
  same("the reply", [hi?.stopReason, hi?.text.length > 0, hi?.usage.output > 0], ["end_turn", true, true]);
  const person = await call("a schema", node, {
    ...ask, messages: [{ role: "user", content: "Ada is 36 years old." }],
    schema: { type: "object", properties: { name: { type: "string" }, age: { type: "integer" } }, required: ["name", "age"], additionalProperties: false },
  });
  same("the reply's fields", [person?.json?.name, person?.json?.age], ["Ada", 36]);
  const messages = [{ role: "user", content: "What is the weather in Lisbon? Use the tool." }];
  const asked = await call("a tool call", node, { ...ask, messages, tools, toolChoice: "required" });
  same("the tool call", [asked?.stopReason, asked?.toolCalls?.[0]?.name, asked?.toolCalls?.[0]?.input?.city], ["tool_use", "get_weather", "Lisbon"]);
  const told = await call("the tool's answer", node, { ...ask, tools, messages: [...messages, asked.message, { role: "tool", toolCallId: asked.toolCalls[0].id, content: { tempC: 21 } }] });
  same("the answer uses it", told?.text.includes("21"), true);
  const cut = await call("cut by maxTokens", node, { model, maxTokens: 5, messages: [{ role: "user", content: "Count to 100" }] });
  same("the stop reason", cut?.stopReason, "max_tokens");
  await call("no such model", node, { ...ask, model: "nope", messages }, { fails: "not_found" });
  await call("a wrong key", node, { ...ask, messages }, { fails: "unauthorized", on: "bad" });
}

export const ACCOUNTS: Record<string, Service> = {
  resend: {
    connector: "resend", needs: ["RESEND_API_KEY"],
    up: async () => ({ connection: { apiKey: env("RESEND_API_KEY") }, bad: { apiKey: WRONG } }),
    async cases(call) {
      // Resend's own sender and test inbox: they need no domain and reach nobody.
      const mail = { from: "onboarding@resend.dev", to: "delivered@resend.dev", subject: "Olá", text: "oi" };
      await call("to the test inbox", "resend/send-email@1", mail);
      await call("a sender that is not ours", "resend/send-email@1", { ...mail, from: "a@example.com" }, { fails: "forbidden" });
      await call("a wrong key", "resend/send-email@1", mail, { fails: "unauthorized", on: "bad" });
    },
  },

  upstash: {
    connector: "upstash", needs: ["UPSTASH_REST_URL", "UPSTASH_REST_TOKEN"],
    up: async () => ({ connection: { url: env("UPSTASH_REST_URL"), token: env("UPSTASH_REST_TOKEN") }, bad: { url: env("UPSTASH_REST_URL"), token: WRONG } }),
    async cases(call) {
      const key = `live:${run}`;
      await call("a value", "upstash/set@1", { key, value: "olá", ttlSeconds: 60 });
      same("the value", (await call("it back", "upstash/get@1", { key }))?.value, "olá");
      same("a missing key", (await call("no such key", "upstash/get@1", { key: `${key}:no` }))?.found, false);
      await call("a counter", "upstash/incr@1", { key: `${key}:n`, by: 2, ttlSeconds: 60 });
      await call("the counter again", "upstash/incr@1", { key: `${key}:n`, by: 3, ttlSeconds: 60 });
      await call("a counter on text", "upstash/incr@1", { key }, { fails: "invalid_input" });
      await call("a wrong token", "upstash/get@1", { key }, { fails: "unauthorized", on: "bad" });
    },
  },

  turso: {
    connector: "turso", needs: ["TURSO_DATABASE_URL", "TURSO_AUTH_TOKEN"],
    up: async () => ({ connection: { url: env("TURSO_DATABASE_URL"), authToken: env("TURSO_AUTH_TOKEN") }, bad: { url: env("TURSO_DATABASE_URL"), authToken: WRONG } }),
    async cases(call) {
      const t = `live_${run}`;
      await call("a table and two rows", "turso/batch@1", { statements: [
        { sql: `CREATE TABLE ${t} (id INTEGER PRIMARY KEY, name TEXT UNIQUE)` }, { sql: `INSERT INTO ${t} (name) VALUES (?), (?)`, args: ["Ada", "Zoé"] },
      ] });
      const read = await call("the rows", "turso/execute@1", { sql: `SELECT name FROM ${t} ORDER BY id`, args: [] });
      same("the names", read?.rows?.map((r: any) => (Array.isArray(r) ? r[0] : r.name)), ["Ada", "Zoé"]);
      await call("a repeated name", "turso/execute@1", { sql: `INSERT INTO ${t} (name) VALUES (?)`, args: ["Ada"] }, { fails: "conflict" });
      await call("no such table", "turso/execute@1", { sql: "SELECT * FROM nope" }, { fails: "invalid_input" });
      await call("a wrong token", "turso/execute@1", { sql: "SELECT 1" }, { fails: "unauthorized", on: "bad" });
      await call("cleaning up", "turso/execute@1", { sql: `DROP TABLE ${t}` });
    },
  },

  openrouter: {
    connector: "openrouter", needs: ["OPENROUTER_API_KEY"],
    up: async () => ({ connection: { apiKey: env("OPENROUTER_API_KEY") }, bad: { apiKey: WRONG } }),
    async cases(call) {
      const ask = { model: "openrouter/free", maxTokens: 400, messages: [{ role: "user", content: "Say hi in one word." }] };
      await call("a free model", "openrouter/chat@1", ask);
      await call("no such model", "openrouter/chat@1", { ...ask, model: "nope/nope" }, { fails: "invalid_input" });
      await call("a wrong key", "openrouter/chat@1", ask, { fails: "unauthorized", on: "bad" });
    },
  },

  groq: {
    connector: "groq", needs: ["GROQ_API_KEY"],
    up: async () => ({ connection: { apiKey: env("GROQ_API_KEY") }, bad: { apiKey: WRONG } }),
    cases: (call) => chat(call, "groq/chat@1", "openai/gpt-oss-20b"),
  },

  // The sandbox only (its keys start with $aact_hmlg_): the charges are paid with Asaas's published test card and taken back.
  asaas: {
    connector: "asaas", needs: ["ASAAS_SANDBOX_API_KEY"],
    up: async () => ({ connection: { apiKey: env("ASAAS_SANDBOX_API_KEY"), apiBase: ASAAS, webhookToken: "live-webhook-token-0123456789abcdef" }, bad: { apiKey: WRONG, apiBase: ASAAS } }),
    async cases(call, kit) {
      const auth = { access_token: env("ASAAS_SANDBOX_API_KEY") };
      const cpfCnpj = cpf();
      const customer = (await call("a customer", "asaas/create-customer@1", { name: "Live Test", cpfCnpj, notificationDisabled: true, externalReference: `live-${run}` }))?.customerId;
      const dueDate = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
      const made: string[] = [];
      try {
        await call("a customer with a wrong CPF", "asaas/create-customer@1", { name: "Live Test", cpfCnpj: "11111111111" }, { fails: "invalid_input" });
        const pix = await call("a Pix charge", "asaas/create-charge@1", { customer, billingType: "PIX", value: 49.9, dueDate, externalReference: `live-${run}-pix` });
        made.push(pix.id);
        same("the Pix charge", [pix.status, pix.value, pix.paid], ["PENDING", 49.9, false]);
        same("its Pix code", (await call("its QR code", "asaas/get-pix-qrcode@1", { id: pix.id }))?.payload.startsWith("000201"), true);
        const slip = await call("a boleto", "asaas/create-charge@1", { customer, billingType: "BOLETO", value: 20, dueDate });
        made.push(slip.id);
        same("the boleto's address", typeof slip.bankSlipUrl, "string");
        same("the charge by reference", (await call("by reference", "asaas/get-charge@1", { externalReference: `live-${run}-pix` }))?.id, pix.id);
        await call("less than R$ 5", "asaas/create-charge@1", { customer, billingType: "PIX", value: 1, dueDate }, { fails: "invalid_input" });
        await call("no such charge", "asaas/get-charge@1", { id: "pay_nope" }, { fails: "not_found" });
        await call("a wrong key", "asaas/get-charge@1", { id: pix.id }, { fails: "unauthorized", on: "bad" });

        const { creditCardToken } = await kit.json("POST", `${ASAAS}/creditCard/tokenizeCreditCard`, auth, {
          customer, remoteIp: "203.0.113.7",
          creditCard: { holderName: "LIVE TEST", number: "4539656048392220", expiryMonth: "12", expiryYear: `${new Date().getFullYear() + 2}`, ccv: "123" },
          creditCardHolderInfo: { name: "Live Test", email: "live@example.com", cpfCnpj, postalCode: "01310100", addressNumber: "1", phone: "11987654321" },
        });
        const card = await call("a card charge", "asaas/create-charge@1", { customer, billingType: "CREDIT_CARD", value: 30, dueDate, creditCardToken, remoteIp: "203.0.113.7" });
        same("the card charge", [card.status, card.paid], ["CONFIRMED", true]);
        // Asaas refuses any refund of a card for some seconds after the charge.
        await call("a refund of a part on the day it was paid", "asaas/refund-charge@2", { id: card.id, amountCents: 1000 }, { fails: "provider_rejected", busyFor: 60 });
        const all = await call("a refund of it all", "asaas/refund-charge@2", { id: card.id, full: true }, { busyFor: 60 });
        same("all back", [all?.status, all?.refundedValue], ["REFUNDED", 30]);
        await call("a refund of a charge nobody paid", "asaas/refund-charge@2", { id: pix.id, full: true }, { fails: "provider_rejected" });
        const hook = { headers: { "Asaas-Access-Token": "live-webhook-token-0123456789abcdef" }, rawBody: "{}" };
        same("the webhook's token", (await call("a webhook's token", "asaas/verify-webhook@1", hook))?.valid, true);
      } finally {
        for (const id of made) await kit.json("DELETE", `${ASAAS}/payments/${id}`, auth);
        if (customer) await kit.json("DELETE", `${ASAAS}/customers/${customer}`, auth);
      }
    },
  },

  // On the cheapest model; Claude Haiku 5.5 takes no temperature. The key's budget is real money: the run says what it used.
  anthropic: {
    connector: "anthropic", needs: ["ANTHROPIC_API_KEY"],
    up: async () => ({ connection: { apiKey: env("ANTHROPIC_API_KEY") }, bad: { apiKey: WRONG } }),
    async cases(ask, kit) {
      const model = "claude-haiku-5-5";
      const used = { input: 0, output: 0 };
      const add = (u: any) => ((used.input += u?.input ?? 0), (used.output += u?.output ?? 0));
      const call: Call = async (...args) => {
        const out = await ask(...args);
        add(out?.usage);
        return out;
      };
      const v2 = "anthropic/message@2";
      try {
        const old = { model, maxTokens: 800, messages: [{ role: "user", content: "Say hi." }] };
        const hi = await call("a reply", "anthropic/message@1", { ...old, system: "Answer in one word." });
        same("the reply", [hi?.stopReason, hi?.text.length > 0, hi?.usage.output > 0], ["end_turn", true, true]);
        await call("no such model", "anthropic/message@1", { ...old, model: "nope" }, { fails: "not_found" });
        await call("a wrong key", "anthropic/message@1", old, { fails: "unauthorized", on: "bad" });

        await chat(call, v2, model, { effort: "low" });
        const messages = [{ role: "user", content: "Count from 1 to 10, digits only, separated by spaces." }];
        const stopped = await call("a stop sequence", v2, { model, maxTokens: 800, messages, stopSequences: ["5"] });
        same("where it stopped", [stopped?.stopReason, stopped?.text.includes("4"), stopped?.text.includes("6")], ["stop_sequence", true, false]);
        await call("a temperature the model refuses", v2, { model, maxTokens: 800, messages, temperature: 0.3 }, { fails: "invalid_input" });
        const forced = { model: "claude-sonnet-5-6", maxTokens: 50, messages, toolChoice: "required", tools: [{ name: "t", inputSchema: { type: "object", properties: {} } }] };
        await call("a forced tool the model refuses", v2, forced, { fails: "invalid_input" });
        const cached = { model, maxTokens: 800, messages, effort: "low", cacheSystem: true, system: `Run ${run}. ${"Answer with digits and spaces, nothing else. ".repeat(700)}` };
        same("the cache is written", (await call("a long system prompt", v2, cached))?.usage.cacheWrite > 0, true);
        same("the cache is read", (await call("the same one again", v2, cached))?.usage.cacheRead > 0, true);

        const count = await call("the tokens of a request", "anthropic/count-tokens@1", { model, messages });
        same("the count", count?.inputTokens > 10, true);
        await call("no such model", "anthropic/count-tokens@1", { model: "nope", messages }, { fails: "not_found" });
        await call("a wrong key", "anthropic/count-tokens@1", { model, messages }, { fails: "unauthorized", on: "bad" });

        const told = await kit.stream(v2, { model, maxTokens: 1500, effort: "low", messages: [{ role: "user", content: "Tell a story of about 150 words about a lighthouse." }] });
        add(told.output.usage);
        same("the story comes in pieces that make the whole", [told.pieces.length > 3, told.pieces.join("") === told.output.text, told.output.stopReason], [true, true, "end_turn"]);
        const weather = await kit.stream(v2, {
          model, maxTokens: 800, effort: "low", messages: [{ role: "user", content: "What is the weather in Lisbon? Use the tool." }],
          tools: [{ name: "get_weather", description: "Weather of a city", inputSchema: { type: "object", properties: { city: { type: "string" } }, required: ["city"] } }],
        });
        add(weather.output.usage);
        same("a tool call in pieces", [weather.output.stopReason, weather.output.toolCalls?.[0]?.input?.city], ["tool_use", "Lisbon"]);
      } finally {
        console.log(`  used about ${used.input} input and ${used.output} output tokens`);
      }
    },
  },

  mistral: {
    connector: "mistral", needs: ["MISTRAL_API_KEY"],
    up: async () => ({ connection: { apiKey: env("MISTRAL_API_KEY") }, bad: { apiKey: WRONG } }),
    async cases(call) {
      await chat(call, "mistral/chat@1", "mistral-small-latest");
      const vectors = await call("two vectors", "mistral/embed@1", { model: "mistral-embed", inputs: ["oi", "olá"] });
      same("the vectors", vectors?.vectors.map((v: number[]) => v.length), [1024, 1024]);
      const short = await call("eight dimensions", "mistral/embed@1", { model: "codestral-embed", inputs: ["let a = 1"], dimensions: 8 });
      same("the short vector", short?.vectors[0].length, 8);
    },
  },

  clickup: {
    connector: "clickup", needs: ["CLICKUP_TOKEN"],
    up: async () => ({ connection: { token: env("CLICKUP_TOKEN"), webhookSecret: "live-secret" }, bad: { token: "pk_1_WRONG" } }),
    async cases(call, kit) {
      const api = "https://api.clickup.com/api/v2";
      const auth = { authorization: env("CLICKUP_TOKEN") };
      const spaceId = (await call("the spaces", "clickup/list-spaces@1", {}))?.workspaces[0]?.spaces[0]?.id;
      const list = await kit.json("POST", `${api}/space/${spaceId}/list`, auth, { name: `live-${run}` });
      try {
        same("our list", (await call("the lists", "clickup/list-lists@1", { spaceId }))?.lists.some((l: any) => l.id === list.id), true);
        const task = { listId: list.id, name: "Olá", markdown: "**bold** text", priority: 2, tags: ["live"], dueDate: Date.now() + 86_400_000 };
        const taskId = (await call("a task", "clickup/create-task@1", task))?.id;
        const read = await call("it back", "clickup/get-task@1", { taskId });
        same("the task", [read?.name, read?.priority, read?.tags, read?.listId, read?.description.trim()], ["Olá", "high", ["live"], list.id, "bold text"]);
        await call("another name", "clickup/update-task@1", { taskId, name: "Renamed", priority: 3 });
        await call("no such status", "clickup/update-task@1", { taskId, status: "nope" }, { fails: "invalid_input" });
        await call("a comment", "clickup/add-comment@1", { taskId, text: "A comment" });
        await call("a tag", "clickup/tag-task@1", { taskId, tag: "second" });
        await call("the tag off", "clickup/tag-task@1", { taskId, tag: "second", remove: true });
        const all = await call("the tasks", "clickup/list-tasks@1", { listId: list.id });
        same("the list's tasks", [all?.tasks.map((t: any) => t.name), all?.lastPage], [["Renamed"], true]);
        same("the delete", (await call("a delete", "clickup/delete-task@1", { taskId }))?.deleted, true);
        same("the second delete", (await call("deleting it again", "clickup/delete-task@1", { taskId }))?.deleted, false);
        await call("no such task", "clickup/get-task@1", { taskId: "nope" }, { fails: "not_found" });
        await call("a wrong token", "clickup/list-spaces@1", {}, { fails: "unauthorized", on: "bad" });
      } finally {
        await kit.json("DELETE", `${api}/list/${list.id}`, auth);
      }
    },
  },

  // An app installed on a development store of the same organization: its client id and secret make a token for a day.
  shopify: {
    connector: "shopify", needs: ["SHOPIFY_SHOP", "SHOPIFY_CLIENT_ID", "SHOPIFY_CLIENT_SECRET"],
    async up(kit) {
      const shop = env("SHOPIFY_SHOP");
      const { access_token: accessToken } = await kit.json("POST", `https://${shop}/admin/oauth/access_token`, {}, {
        grant_type: "client_credentials", client_id: env("SHOPIFY_CLIENT_ID"), client_secret: env("SHOPIFY_CLIENT_SECRET"),
      });
      return { connection: { shop, accessToken }, bad: { shop, accessToken: WRONG } };
    },
    async cases(call) {
      same("the store", (await call("a query", "shopify/graphql-query@1", { query: "{ shop { myshopifyDomain } }" }))?.data?.shop?.myshopifyDomain, env("SHOPIFY_SHOP"));
      await call("no such field", "shopify/graphql-query@1", { query: "{ shop { nope } }" }, { fails: "invalid_input" });
      const mutation = "mutation ($product: ProductCreateInput!) { productCreate(product: $product) { product { id } userErrors { field message } } }";
      const made = await call("a product", "shopify/graphql-mutation@1", { mutation, variables: { product: { title: `Live ${run}`, status: "DRAFT" } } });
      const id = made?.data?.productCreate?.product?.id;
      await call("a product without a title", "shopify/graphql-mutation@1", { mutation, variables: { product: { title: "" } } }, { fails: "provider_rejected" });
      const { products } = await call("the products", "shopify/list-products@1", { limit: 5, query: "status:draft" });
      const found = products.find((p: any) => p.id === id);
      same("our product", [found?.title, found?.productStatus, found?.variants.length], [`Live ${run}`, "DRAFT", 1]);
      await call("the orders", "shopify/list-orders@1", { limit: 5 });
      await call("deleting it", "shopify/graphql-mutation@1", { mutation: "mutation ($input: ProductDeleteInput!) { productDelete(input: $input) { deletedProductId userErrors { message } } }", variables: { input: { id } } });
      await call("a wrong token", "shopify/graphql-query@1", { query: "{ shop { name } }" }, { fails: "unauthorized", on: "bad" });
    },
  },

  // A bot from @BotFather, and the chat of a person who pressed Start on it: a bot cannot write first.
  telegram: {
    connector: "telegram", needs: ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID"],
    up: async () => ({ connection: { token: env("TELEGRAM_BOT_TOKEN"), webhookSecret: "live-secret" }, bad: { token: "1:wrong" } }),
    async cases(call, kit) {
      const chatId = env("TELEGRAM_CHAT_ID");
      await call("a wrong token", "telegram/send-message@1", { chatId, text: "x" }, { fails: "unauthorized", on: "bad" });
      await call("no such chat", "telegram/send-message@1", { chatId: "1", text: "x" }, { fails: "not_found" });
      await call("no such file", "telegram/get-file@1", { fileId: "nope" }, { fails: "invalid_input" });
      await call("an old tap", "telegram/answer-callback@1", { callbackQueryId: "1" }, { fails: "invalid_input" });
      await call("a webhook", "telegram/set-webhook@1", { url: "https://example.com/telegram", secretToken: "live-secret", allowedUpdates: ["message"] });
      await call("a webhook without https", "telegram/set-webhook@1", { url: "http://example.com/telegram" }, { fails: "invalid_input" });
      await call("the webhook off", "telegram/set-webhook@1", { url: "" });

      await call("typing", "telegram/send-chat-action@1", { chatId });
      const sent = await call("a message with buttons", "telegram/send-message@1", {
        chatId, text: "<b>Olá</b> from the connector tests", parseMode: "HTML", disableNotification: true, buttons: [[{ text: "Site", url: "https://example.com" }, { text: "OK", data: "ok" }]],
      });
      const messageId = sent.messageId;
      await call("broken HTML", "telegram/send-message@1", { chatId, text: "<b>x", parseMode: "HTML" }, { fails: "invalid_input" });
      const reply = await call("a reply", "telegram/send-message@1", { chatId, text: "A reply", replyToMessageId: messageId, disableNotification: true });
      const edit = { chatId, messageId, text: "Edited" };
      same("the edit", (await call("an edit", "telegram/edit-message@1", edit))?.changed, true);
      same("the same edit", (await call("the same edit", "telegram/edit-message@1", edit))?.changed, false);
      await call("a pin", "telegram/pin-message@1", { chatId, messageId, silent: true });
      await call("the pin off", "telegram/pin-message@1", { chatId, messageId, pinned: false });
      const photo = await call("a photo by URL", "telegram/send-media@1", { chatId, type: "photo", media: "https://www.python.org/static/community_logos/python-logo.png", caption: "By URL" });
      const file = await call("a document by its bytes", "telegram/send-media@1", { chatId, type: "document", contentBase64: Buffer.from("olá").toString("base64"), filename: "ola.txt", caption: "By bytes" });
      const place = await call("a place", "telegram/send-location@1", { chatId, latitude: 38.72, longitude: -9.14 });
      const poll = await call("a quiz", "telegram/send-poll@1", { chatId, question: "2 + 2?", options: ["3", "4"], correctOption: 1 });
      same("the person", (await call("the chat's person", "telegram/get-chat-member@1", { chatId, userId: Number(chatId) }))?.isMember, true);

      // No node answers a sent file's id (a real bot reads it in the update), so one is sent by hand.
      const { result } = await kit.json("POST", `https://api.telegram.org/bot${env("TELEGRAM_BOT_TOKEN")}/sendPhoto`, {}, { chat_id: chatId, photo: "https://www.python.org/static/community_logos/python-logo.png", disable_notification: true });
      const got = await call("a file back", "telegram/get-file@1", { fileId: result.photo.at(-1).file_id });
      same("the file's size", got?.size, result.photo.at(-1).file_size);

      const pinNotice = photo.messageId - 1; // the chat's own "pinned a message"
      for (const id of [messageId, reply.messageId, pinNotice, photo.messageId, file.messageId, place.messageId, poll.messageId, result.message_id])
        same("the delete", (await call(`deleting ${id}`, "telegram/delete-message@1", { chatId, messageId: id }))?.deleted, true);
      same("the second delete", (await call("deleting it again", "telegram/delete-message@1", { chatId, messageId }))?.deleted, false);
    },
  },

  elevenlabs: {
    connector: "elevenlabs", needs: ["ELEVENLABS_API_KEY"],
    up: async () => ({ connection: { apiKey: env("ELEVENLABS_API_KEY") }, bad: { apiKey: WRONG } }),
    async cases(call) {
      const voice = "JBFqnCBsd6RMkjVDRZzb"; // George, one of the voices every account has
      const said = await call("two letters", "elevenlabs/speak@1", { text: "Oi", voice });
      if (said && !(said.contentBase64?.length > 1000)) throw new Error("no audio came back");
      await call("no such voice", "elevenlabs/speak@1", { text: "Oi", voice: "nope" }, { fails: "not_found" });
      await call("a wrong key", "elevenlabs/speak@1", { text: "Oi", voice }, { fails: "unauthorized", on: "bad" });
    },
  },

  posthog: {
    connector: "posthog", needs: ["POSTHOG_API_KEY"],
    up: async () => ({ connection: { apiKey: env("POSTHOG_API_KEY") }, bad: { apiKey: WRONG } }),
    async cases(call) {
      const distinctId = `live-${run}`;
      await call("an event", "posthog/capture@1", { event: "live test", distinctId, properties: { n: 1 } });
      await call("a person", "posthog/identify@1", { distinctId, set: { plan: "pro" } });
      same("a flag nobody made", (await call("no such flag", "posthog/flag@1", { key: "nope", distinctId }))?.enabled, false);
      await call("a wrong key", "posthog/flag@1", { key: "nope", distinctId }, { fails: "unauthorized", on: "bad" });
    },
  },

  cloudinary: {
    connector: "cloudinary", needs: ["CLOUDINARY_CLOUDINARY_URL"],
    async up() {
      const url = new URL(env("CLOUDINARY_CLOUDINARY_URL"));
      const fields: Fields = { cloudName: url.hostname, apiKey: url.username, apiSecret: url.password };
      return { connection: fields, bad: { ...fields, apiSecret: WRONG } };
    },
    async cases(call) {
      const image = { contentBase64: PNG, publicId: `ponto-${run}`, folder: "live", tags: ["a", "b"] };
      const first = await call("an image", "cloudinary/upload@1", image);
      same("the image", [first?.status, first?.format, first?.width], ["uploaded", "png", 1]);
      const again = await call("the same id", "cloudinary/upload@1", image);
      same("the second upload", [again?.status, again?.url], ["existing", first?.url]);
      same("the new width", (await call("a transformation", "cloudinary/upload@1", { contentBase64: PNG, transformation: "c_scale,w_20" }))?.width, 20);
      await call("not an image", "cloudinary/upload@1", { contentBase64: "b2k=", mimeType: "image/png" }, { fails: "invalid_input" });
      await call("a wrong secret", "cloudinary/upload@1", { contentBase64: PNG }, { fails: "unauthorized", on: "bad" });
    },
  },

  clerk: {
    connector: "clerk", needs: ["CLERK_ENVIRONMENTS"],
    async up(kit) {
      const { publishable_key: publishableKey, secret_key: secretKey } = JSON.parse(env("CLERK_ENVIRONMENTS")).development;
      const auth = { authorization: `Bearer ${secretKey}` };
      const user = await kit.json("POST", `${CLERK}/users`, auth, { email_address: [EMAIL], first_name: "Ada", skip_password_requirement: true, public_metadata: { plan: "pro" } });
      const session = await kit.json("POST", `${CLERK}/sessions`, auth, { user_id: user.id });
      const { jwt } = await kit.json("POST", `${CLERK}/sessions/${session.id}/tokens`, auth, { expires_in_seconds: 600 });
      clerk = { userId: user.id, sessionToken: jwt };
      return { connection: { secretKey, publishableKey }, bad: { secretKey: "sk_test_wrong" } };
    },
    async cases(call) {
      const { userId, sessionToken } = clerk;
      const user = await call("a user", "clerk/get-user@1", { userId });
      same("the user", [user?.primaryEmail, user?.firstName, user?.publicMetadata], [EMAIL, "Ada", { plan: "pro" }]);
      await call("no such user", "clerk/get-user@1", { userId: "user_nope" }, { fails: "not_found" });
      await call("a wrong key", "clerk/get-user@1", { userId }, { fails: "unauthorized", on: "bad" });
      same("the session's user", (await call("a real session", "clerk/verify-session@1", { sessionToken }))?.userId, userId);
      const [head, body, signature] = sessionToken.split(".") as [string, string, string];
      const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, "base64url").toString()), sub: "user_other" })).toString("base64url");
      await call("a forged session", "clerk/verify-session@1", { sessionToken: `${head}.${forged}.${signature}` }, { fails: "invalid_signature" });
    },
  },

  auth0: {
    connector: "auth0", needs: ["AUTH0_DOMAIN", "AUTH0_CLIENT_ID", "AUTH0_CLIENT_SECRET"],
    async up(kit) {
      const user = await kit.json("POST", `https://${env("AUTH0_DOMAIN")}/api/v2/users`, await auth0(kit), {
        connection: "Username-Password-Authentication", email: `live-${run}@example.com`, password: `Live-${crypto.randomUUID()}`, verify_email: false,
      });
      auth0User = user.user_id;
      const fields: Fields = { domain: env("AUTH0_DOMAIN"), clientId: env("AUTH0_CLIENT_ID"), clientSecret: env("AUTH0_CLIENT_SECRET") };
      return { connection: fields, bad: { ...fields, clientSecret: WRONG } };
    },
    async cases(call) {
      await call("metadata", "auth0/update-user-metadata@1", { userId: auth0User, userMetadata: { plan: "pro" } });
      same("the metadata", (await call("a user", "auth0/get-user@1", { userId: auth0User }))?.userMetadata, { plan: "pro" });
      await call("no such user", "auth0/get-user@1", { userId: "auth0|nope" }, { fails: "not_found" });
      await call("a wrong secret", "auth0/get-user@1", { userId: auth0User }, { fails: "unauthorized", on: "bad" });
    },
  },

  // Stripe Projects gives the Track API's key and no App API key, so send-email is not called.
  "customer-io": {
    connector: "customer-io", needs: ["CUSTOMERIO_SITE_ID", "CUSTOMERIO_API_KEY"],
    up: async () => ({ connection: { siteId: env("CUSTOMERIO_SITE_ID"), trackKey: env("CUSTOMERIO_API_KEY") }, bad: { siteId: env("CUSTOMERIO_SITE_ID"), trackKey: WRONG } }),
    async cases(call) {
      const personId = `live-${run}`;
      same("the person", (await call("a person", "customer-io/identify@1", { personId, attributes: { plan: "pro" } }))?.updated, true);
      same("the event", (await call("an event", "customer-io/track-event@1", { personId, name: "live_test", data: { from: "blok-catalog" } }))?.status, "sent");
      await call("a wrong key", "customer-io/identify@1", { personId }, { fails: "unauthorized", on: "bad" });
    },
  },

  // Stripe Projects gives no service_role key and no table, so this checks only what the public key can reach.
  supabase: {
    connector: "supabase", needs: ["SUPABASE_PROJECT_URL", "SUPABASE_PUBLISHABLE_KEY"],
    up: async () => ({ connection: { url: env("SUPABASE_PROJECT_URL"), serviceKey: env("SUPABASE_PUBLISHABLE_KEY") }, bad: { url: env("SUPABASE_PROJECT_URL"), serviceKey: WRONG } }),
    async cases(call) {
      await call("no such table", "supabase/select@1", { table: "nope" }, { fails: "not_found" });
      await call("a wrong key", "supabase/select@1", { table: "nope" }, { fails: "unauthorized", on: "bad" });
    },
  },
};
