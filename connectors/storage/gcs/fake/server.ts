// A fake Google Cloud Storage (JSON API media upload, download, delete; V4 signed URLs) and Google's OAuth 2.0 token
// endpoint (JWT bearer grant), on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL, bucket and access token: bind them as the gcs connection)
// It checks the way Google does, with its own code: the JWT's RS256 signature against the service account's public key,
// a Bearer token it issued, a V4 URL's signature. Errors are Google's {"error": {"code", "message", "errors"}}.
import { createHash, createPublicKey, verify, type KeyObject } from "node:crypto";
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

export const FAKE_BUCKET = "files";
export const MISSING_BUCKET = "missing"; // 404: the bucket does not exist
export const LOCKED_BUCKET = "locked"; // 403: the account may not touch it
export const FAKE_ACCESS_TOKEN = "ya29.fake-access-token";
export const FAKE_EMAIL = "blok@fake-project.iam.gserviceaccount.com";
export const SLOW_KEY = "slow.txt"; // answered after 300 ms

const gError = (code: number, message: string, reason = "error") =>
  Response.json({ error: { code, message, errors: [{ message, domain: "global", reason }] } }, { status: code });

const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

function jwtOk(assertion: string, key: KeyObject, tokenUri: string) {
  const [h, c, s] = assertion.split(".");
  if (!h || !c || !s) return false;
  if (!verify("RSA-SHA256", Buffer.from(`${h}.${c}`), key, Buffer.from(s, "base64url"))) return false;
  const claims = JSON.parse(Buffer.from(c, "base64url").toString());
  const now = Date.now() / 1000;
  return claims.iss === FAKE_EMAIL && claims.aud === tokenUri && claims.exp > now && claims.iat <= now + 5 &&
    String(claims.scope).includes("devstorage");
}

function signedUrlOk(req: Recorded, key: KeyObject) {
  const q = req.query;
  const date = q.get("X-Goog-Date") ?? "";
  const started = Date.UTC(+date.slice(0, 4), +date.slice(4, 6) - 1, +date.slice(6, 8), +date.slice(9, 11), +date.slice(11, 13), +date.slice(13, 15));
  if (started + Number(q.get("X-Goog-Expires")) * 1000 < Date.now()) return false;
  const signed = (q.get("X-Goog-SignedHeaders") ?? "").split(";");
  const headers = signed.map((h) => `${h}:${req.headers.get(h) ?? ""}\n`).join("");
  const query = [...q].filter(([k]) => k !== "X-Goog-Signature").map(([k, v]) => `${enc(k)}=${enc(v)}`).sort().join("&");
  const canonical = [req.method, req.path, query, headers, signed.join(";"), "UNSIGNED-PAYLOAD"].join("\n");
  const scope = (q.get("X-Goog-Credential") ?? "").split("/").slice(1).join("/");
  const toSign = ["GOOG4-RSA-SHA256", date, scope, createHash("sha256").update(canonical).digest("hex")].join("\n");
  return verify("RSA-SHA256", Buffer.from(toSign), key, Buffer.from(q.get("X-Goog-Signature") ?? "", "hex"));
}

// publicKey: the service account's public key (PEM or KeyObject), to check the JWTs and signed URLs it signs.
export function startFakeGcs(publicKey: string | KeyObject) {
  const key = typeof publicKey === "string" ? createPublicKey(publicKey) : publicKey;
  const objects = new Map<string, { body: string; contentType: string; generation: number }>();
  const issued = new Set<string>([FAKE_ACCESS_TOKEN]);
  let n = 0;
  const fake = startFakeHttp(async (req) => {
    if (req.path === "/token" && req.method === "POST") {
      const form = new URLSearchParams(typeof req.body === "string" ? req.body : "");
      if (form.get("grant_type") !== "urn:ietf:params:oauth:grant-type:jwt-bearer" || !jwtOk(form.get("assertion") ?? "", key, `${fake.url}/token`))
        return Response.json({ error: "invalid_grant", error_description: "Invalid JWT Signature." }, { status: 400 });
      const token = `ya29.fake-${++n}`;
      issued.add(token);
      return Response.json({ access_token: token, expires_in: 3599, token_type: "Bearer" });
    }
    let bucket: string;
    let name: string;
    const upload = /^\/upload\/storage\/v1\/b\/([^/]+)\/o$/.exec(req.path);
    const object = /^\/storage\/v1\/b\/([^/]+)\/o\/([^/]+)$/.exec(req.path);
    if (req.query.has("X-Goog-Signature")) {
      const [, b = "", ...rest] = req.path.split("/");
      [bucket, name] = [decodeURIComponent(b), rest.map(decodeURIComponent).join("/")];
      if (!signedUrlOk(req, key)) return new Response("<Error><Code>SignatureDoesNotMatch</Code></Error>", { status: 403 });
    } else {
      const auth = req.headers.get("authorization") ?? "";
      if (!auth.startsWith("Bearer ") || !issued.has(auth.slice(7))) return gError(401, "Invalid Credentials", "authError");
      if (upload) [bucket, name] = [decodeURIComponent(upload[1]!), req.query.get("name") ?? ""];
      else if (object) [bucket, name] = [decodeURIComponent(object[1]!), decodeURIComponent(object[2]!)];
      else return gError(404, "Not Found", "notFound");
    }
    if (bucket === LOCKED_BUCKET)
      return gError(403, `${FAKE_EMAIL} does not have storage.objects.get access to the Google Cloud Storage object.`, "forbidden");
    if (bucket !== FAKE_BUCKET) return gError(404, "The specified bucket does not exist.", "notFound");
    if (name === SLOW_KEY) await Bun.sleep(300);
    if (!name) return gError(400, "Required parameter: name", "required");
    const at = `${bucket}/${name}`;
    if (req.method === "POST" || req.method === "PUT") {
      if (upload && req.query.get("uploadType") !== "media") return gError(400, "Invalid upload type", "invalid");
      const body = req.body === null ? "" : typeof req.body === "string" ? req.body : JSON.stringify(req.body);
      const generation = 1_700_000_000_000_000 + ++n;
      const contentType = req.headers.get("content-type") ?? "application/octet-stream";
      objects.set(at, { body, contentType, generation });
      if (!upload) return new Response(null, { status: 200 });
      return Response.json({
        kind: "storage#object", name, bucket, generation: String(generation), contentType,
        size: String(Buffer.byteLength(body)), etag: `CJ${generation}EAE=`,
      });
    }
    const found = objects.get(at);
    if (!found) return gError(404, `No such object: ${at}`, "notFound");
    if (req.method === "GET") {
      if (upload || (!req.query.has("X-Goog-Signature") && req.query.get("alt") !== "media"))
        return gError(400, "this fake serves only alt=media", "invalid");
      return new Response(found.body, {
        headers: {
          "content-type": found.contentType,
          "x-goog-generation": String(found.generation),
          "x-goog-stored-content-length": String(Buffer.byteLength(found.body)),
        },
      });
    }
    if (req.method === "DELETE") {
      objects.delete(at);
      return new Response(null, { status: 204 });
    }
    return gError(405, "Method not allowed", "methodNotAllowed");
  });
  return Object.assign(fake, {
    objects,
    revoke: () => {
      issued.clear();
      issued.add(FAKE_ACCESS_TOKEN);
    },
    tokenRequests: () => fake.requestsTo("/token", "POST").length,
  });
}

if (import.meta.main) {
  const { generateKeyPairSync } = await import("node:crypto");
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const fake = startFakeGcs(publicKey);
  const sa = { client_email: FAKE_EMAIL, private_key: privateKey.export({ type: "pkcs8", format: "pem" }), token_uri: `${fake.url}/token` };
  console.log(`fake Google Cloud Storage on ${fake.url}  (bucket ${FAKE_BUCKET}, accessToken ${FAKE_ACCESS_TOKEN})`);
  console.log(`serviceAccountJson (a key made for this run): ${JSON.stringify(JSON.stringify(sa))}`);
}
