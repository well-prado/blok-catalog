// A fake Azure Blob Storage (Put Blob, Get Blob, Delete Blob) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL, account, key and container: bind them as the azure-blob connection)
// It checks every request the way Azure does, with its own code: a Shared Key Authorization header, the connection's
// SAS token, or a service SAS made by presign. Errors are Azure's XML <Error><Code/><Message/></Error>.
import { createHmac } from "node:crypto";
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

export const FAKE_ACCOUNT = "blokfake";
export const FAKE_KEY = Buffer.from("blok-catalog fake azure account key, not a secret").toString("base64");
export const FAKE_CONTAINER = "files";
export const MISSING_CONTAINER = "missing"; // answers 404 ContainerNotFound
export const LOCKED_CONTAINER = "locked"; // answers 403 AuthorizationFailure: the credential may not touch it
export const SLOW_KEY = "slow.txt"; // answered after 300 ms
export const FAKE_SAS = "sv=2022-11-02&ss=b&srt=co&sp=rwdc&se=2030-01-01T00:00:00Z&spr=https,http&sig=ZmFrZS1zYXMtc2lnbmF0dXJl";

const xmlError = (status: number, code: string, message: string) =>
  new Response(`<?xml version="1.0" encoding="utf-8"?><Error><Code>${code}</Code><Message>${message}\nRequestId:fake</Message></Error>`, {
    status,
    headers: { "content-type": "application/xml", "x-ms-error-code": code },
  });

const hmac = (s: string) => createHmac("sha256", Buffer.from(FAKE_KEY, "base64")).update(s, "utf8").digest("base64");

function sharedKeyOk(req: Recorded, query: URLSearchParams) {
  const h = (k: string) => req.headers.get(k) ?? "";
  const length = h("content-length") === "0" ? "" : h("content-length");
  const std = [h("content-encoding"), h("content-language"), length, h("content-md5"), h("content-type"), h("date"),
    h("if-modified-since"), h("if-match"), h("if-none-match"), h("if-unmodified-since"), h("range")];
  const ms = [...req.headers.keys()].filter((k) => k.startsWith("x-ms-")).sort().map((k) => `${k}:${h(k).trim()}\n`).join("");
  const q = [...new Set(query.keys())].sort().map((k) => `\n${k.toLowerCase()}:${query.getAll(k).sort().join(",")}`).join("");
  const toSign = `${req.method}\n${std.join("\n")}\n${ms}/${FAKE_ACCOUNT}${req.path}${q}`;
  return h("authorization") === `SharedKey ${FAKE_ACCOUNT}:${hmac(toSign)}`;
}

function serviceSasOk(req: Recorded, container: string, blob: string) {
  const q = req.query;
  const get = (k: string) => q.get(k) ?? "";
  if (get("sr") !== "b" || new Date(get("se")).getTime() < Date.now()) return false;
  const need = req.method === "GET" ? "r" : req.method === "PUT" ? "w" : "d";
  if (!get("sp").includes(need)) return false;
  const fields = [get("sp"), get("st"), get("se"), `/blob/${FAKE_ACCOUNT}/${container}/${blob}`, get("si"), get("sip"), get("spr"),
    get("sv"), "b", "", "", get("rscc"), get("rscd"), get("rsce"), get("rscl"), get("rsct")];
  return get("sig") === hmac(fields.join("\n"));
}

const sameQuery = (a: URLSearchParams, b: URLSearchParams) =>
  [...a.keys()].length === [...b.keys()].length && [...a].every(([k, v]) => b.get(k) === v);

export function startFakeAzure() {
  const blobs = new Map<string, { body: string; contentType: string; etag: string }>();
  let n = 0;
  const fake = startFakeHttp(async (req) => {
    const [, container = "", ...rest] = req.path.split("/");
    const blob = rest.map(decodeURIComponent).join("/");
    const authed = req.query.has("sig")
      ? sameQuery(req.query, new URLSearchParams(FAKE_SAS)) || serviceSasOk(req, decodeURIComponent(container), blob)
      : sharedKeyOk(req, req.query);
    if (!authed)
      return xmlError(403, "AuthenticationFailed", "Server failed to authenticate the request. Make sure the value of Authorization header is formed correctly including the signature.");
    if (container === LOCKED_CONTAINER) return xmlError(403, "AuthorizationFailure", "This request is not authorized to perform this operation.");
    if (container !== FAKE_CONTAINER) return xmlError(404, "ContainerNotFound", "The specified container does not exist.");
    if (!blob) return xmlError(400, "InvalidUri", "The requested URI does not represent any resource on the server.");
    if (blob === SLOW_KEY) await Bun.sleep(300);
    const at = `${container}/${blob}`;
    if (req.method === "PUT") {
      if (req.headers.get("x-ms-blob-type") !== "BlockBlob") return xmlError(400, "MissingRequiredHeader", "An HTTP header that's mandatory for this request is not specified.");
      const body = req.body === null ? "" : typeof req.body === "string" ? req.body : JSON.stringify(req.body);
      const etag = `"0x8DC${String(++n).padStart(12, "0")}"`;
      blobs.set(at, { body, contentType: req.headers.get("content-type") ?? "application/octet-stream", etag });
      return new Response(null, { status: 201, headers: { etag } });
    }
    const found = blobs.get(at);
    if (!found) return xmlError(404, "BlobNotFound", "The specified blob does not exist.");
    if (req.method === "GET")
      return new Response(found.body, {
        headers: { "content-type": req.query.get("rsct") ?? found.contentType, etag: found.etag, "x-ms-blob-type": "BlockBlob" },
      });
    if (req.method === "DELETE") {
      blobs.delete(at);
      return new Response(null, { status: 202 });
    }
    return xmlError(405, "UnsupportedHttpVerb", "The resource doesn't support the specified HTTP verb.");
  });
  return Object.assign(fake, { blobs });
}

if (import.meta.main) {
  const fake = startFakeAzure();
  console.log(`fake Azure Blob Storage on ${fake.url}  (accountName ${FAKE_ACCOUNT}, accountKey ${FAKE_KEY}, container ${FAKE_CONTAINER})`);
}
