// Shared by the firebase nodes: who the connection is. Either an access token the app keeps fresh, or a service
// account's key file, whose signed JWT is traded at Google's token URI for a token kept a short while in this module.
import { createHash, createSign } from "node:crypto";

export type Conn = { projectId?: string; accessToken?: string; serviceAccountJson?: string; tokenUri?: string; apiBase?: string };
type Account = { email: string; privateKey: string; tokenUri: string };

const SCOPE = "https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging";
const TIMEOUT_MS = 10_000;
const KEEP_MS = 30 * 60_000;

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

function parsed(conn: Conn): any {
  if (typeof conn.serviceAccountJson !== "string") return conn.serviceAccountJson;
  try {
    return JSON.parse(conn.serviceAccountJson);
  } catch {
    throw fail("unauthorized", "the firebase connection's serviceAccountJson is not JSON");
  }
}

function assertion(a: Account): string {
  const now = Math.floor(Date.now() / 1000);
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const signing = `${part({ alg: "RS256", typ: "JWT" })}.${part({ iss: a.email, scope: SCOPE, aud: a.tokenUri, iat: now, exp: now + 3600 })}`;
  try {
    return `${signing}.${createSign("RSA-SHA256").update(signing).sign(a.privateKey, "base64url")}`;
  } catch {
    throw fail("unauthorized", "the service account's private_key cannot sign");
  }
}

async function exchange(a: Account): Promise<{ token: string; expiresIn: number }> {
  const body = new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: assertion(a) });
  let said = "";
  // Twice at most: a send step that fails here sent nothing, yet its next start could not know that.
  for (let i = 0; i < 2; i++) {
    let res: Response;
    let json: any;
    try {
      res = await fetch(a.tokenUri, { method: "POST", body, signal: AbortSignal.timeout(TIMEOUT_MS) });
      json = await res.json().catch(() => null);
    } catch (e: any) {
      said = e?.name === "TimeoutError" ? "timeout" : (e?.code ?? e?.name);
      continue;
    }
    if (res.ok && typeof json?.access_token === "string") return { token: json.access_token, expiresIn: Number(json.expires_in) || 3600 };
    said = [json?.error, json?.error_description].filter(Boolean).join(": ") || `HTTP ${res.status}`;
    if (res.status === 429) throw fail("rate_limited", `Google's token exchange: ${said}; nothing was sent`);
    if (res.status < 500) throw fail("unauthorized", `Google refused the service account (${said})`);
  }
  throw fail("upstream_unavailable", `Google's token exchange did not answer (${said}); nothing was sent`);
}

// Kept per account: a worker takes many requests at once, so concurrent steps share one exchange in flight.
type Kept = { token: Promise<string>; until: number };
const tokens = new Map<string, Kept>();
const keyOf = (a: Account) => createHash("sha256").update(`${a.email}\0${a.tokenUri}\0${a.privateKey}`).digest("hex");

function accountToken(a: Account): Promise<string> {
  const key = keyOf(a);
  const kept = tokens.get(key);
  if (kept && kept.until > Date.now()) return kept.token;
  const entry: Kept = { until: Date.now() + KEEP_MS, token: Promise.resolve("") };
  entry.token = exchange(a).then(
    ({ token, expiresIn }) => {
      entry.until = Math.min(entry.until, Date.now() + Math.max(0, expiresIn - 300) * 1000);
      return token;
    },
    (e) => {
      if (tokens.get(key) === entry) tokens.delete(key);
      throw e;
    },
  );
  tokens.set(key, entry);
  return entry.token;
}

export type Signed = {
  projectId: string;
  accessToken: string;
  /** Google refused the token (401): a kept one is not used again. */
  refused(): void;
};

/** The project and an access token for one call. */
export async function signIn(conn: Conn | undefined): Promise<Signed> {
  if (!conn?.serviceAccountJson) {
    if (!conn?.projectId || !conn.accessToken)
      throw new Error("the firebase connection needs its projectId and accessToken fields, or serviceAccountJson");
    return { projectId: conn.projectId, accessToken: conn.accessToken, refused: () => {} };
  }
  const sa = parsed(conn);
  const projectId = conn.projectId ?? sa?.project_id;
  if (typeof sa?.client_email !== "string" || typeof sa?.private_key !== "string" || typeof projectId !== "string")
    throw fail("unauthorized", "the firebase connection's serviceAccountJson has no client_email, private_key or project_id");
  const tokenUri = conn.tokenUri ?? (typeof sa.token_uri === "string" ? sa.token_uri : "https://oauth2.googleapis.com/token");
  const account = { email: sa.client_email, privateKey: sa.private_key, tokenUri };
  const accessToken = await accountToken(account);
  return { projectId, accessToken, refused: () => void tokens.delete(keyOf(account)) };
}
