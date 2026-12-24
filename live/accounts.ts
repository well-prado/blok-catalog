// Hosted services, on test accounts that Stripe Projects created (`stripe projects add <service>`). Their keys come from
// the environment, under the names `stripe projects env --pull` writes: bun --env-file=<its .env> live/live.ts resend.
// A service whose keys are missing is skipped when no name is given. Free plans only, so each run makes few calls.
import type { Fields, Kit, Service } from "./live";
import { PNG, same } from "./values";

const env = (name: string) => Bun.env[name] ?? "";
const run = Date.now().toString(36); // keeps one run's rows, keys and users apart from the last one's
const WRONG = "wrong-key";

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
