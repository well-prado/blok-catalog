// A fake S3 (path-style PutObject, GetObject, DeleteObject) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints the endpoint, bucket and keys to bind as the s3 connection)
// It answers like S3 does: errors are XML <Error><Code>…</Code><Message>…</Message></Error>. It reads the access key id
// from the SigV4 Authorization header but checks no signature: tests/minio.test.ts proves signing on a real store.
// Bodies are kept as text (kit/fake-http.ts reads them so), so binary round trips are tested against MinIO only.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_BUCKET = "blok-fake";
export const FAKE_ACCESS_KEY = "fake-access-key";
export const FAKE_SECRET = "fake-secret-access-key";
export const SLOW_KEY = "slow-down"; // answers 503 SlowDown, S3's way to rate limit

const xml = (status: number, code: string, message: string) =>
  new Response(
    `<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code><Message>${message}</Message><RequestId>fake</RequestId></Error>`,
    { status, headers: { "content-type": "application/xml" } },
  );

export function startFakeS3() {
  const objects = new Map<string, { body: string; type: string | null }>();
  const fake = startFakeHttp((req) => {
    const accessKey = /Credential=([^/]+)\//.exec(req.headers.get("authorization") ?? "")?.[1];
    if (accessKey !== FAKE_ACCESS_KEY) return xml(403, "InvalidAccessKeyId", "The Access Key Id you provided does not exist in our records.");
    const [, bucket, ...rest] = req.path.split("/");
    const key = decodeURIComponent(rest.join("/"));
    if (bucket !== FAKE_BUCKET) return xml(404, "NoSuchBucket", "The specified bucket does not exist");
    if (key === SLOW_KEY) return xml(503, "SlowDown", "Please reduce your request rate.");
    if (req.method === "PUT") {
      const body = typeof req.body === "string" || req.body === null ? (req.body ?? "") : JSON.stringify(req.body);
      objects.set(key, { body, type: req.headers.get("content-type") });
      return new Response(null, { headers: { etag: `"${objects.size}"` } });
    }
    if (req.method === "DELETE") {
      objects.delete(key);
      return new Response(null, { status: 204 });
    }
    const found = objects.get(key);
    if (req.method !== "GET") return xml(405, "MethodNotAllowed", "The specified method is not allowed against this resource.");
    if (!found) return xml(404, "NoSuchKey", "The specified key does not exist.");
    return new Response(found.body, { headers: { "content-type": found.type ?? "application/octet-stream" } });
  });
  return { ...fake, objects, reset: () => (fake.reset(), objects.clear()) };
}

if (import.meta.main) {
  const fake = startFakeS3();
  console.log(`fake S3 on ${fake.url}  (bucket: ${FAKE_BUCKET}, accessKeyId: ${FAKE_ACCESS_KEY}, any secretAccessKey)`);
}
