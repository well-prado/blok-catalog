// A fake Nextcloud on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the nextcloud connection's url)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["PUT", "/remote.php/dav/files/fake-nextcloud-username/Reports/may%201.txt", () => new Response(null, { status: 201, headers: { etag: '"e1"' } })],
  ["GET", "/remote.php/dav/files/fake-nextcloud-username/a.txt", () => new Response("oi", { headers: { "content-type": "text/plain" } })],
  ["PROPFIND", "/remote.php/dav/files/fake-nextcloud-username/Reports", () => new Response('<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"><d:response><d:href>/remote.php/dav/files/fake-nextcloud-username/Reports/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response><d:response><d:href>/remote.php/dav/files/fake-nextcloud-username/Reports/a%20%26%20b.txt</d:href><d:propstat><d:prop><d:getlastmodified>Thu, 01 Jan 2026 00:00:00 GMT</d:getlastmodified><d:getcontentlength>4</d:getcontentlength><d:getcontenttype>text/plain</d:getcontenttype><d:resourcetype/></d:prop></d:propstat></d:response><d:response><d:href>/remote.php/dav/files/fake-nextcloud-username/Reports/2026/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response></d:multistatus>', { status: 207 })],
  ["MKCOL", "/remote.php/dav/files/fake-nextcloud-username/Reports", () => new Response(null, { status: 201 })],
  ["DELETE", "/remote.php/dav/files/fake-nextcloud-username/old.txt", () => new Response(null, { status: 204 })],
  ["POST", "/ocs/v2.php/apps/files_sharing/api/v1/shares", () => Response.json({ ocs: { meta: { status: "ok", statuscode: 200 }, data: { id: "7", url: "https://cloud.example.com/s/abc" } } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Basic ZmFrZS1uZXh0Y2xvdWQtdXNlcm5hbWU6ZmFrZS1uZXh0Y2xvdWQtcGFzc3dvcmQ=";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Nextcloud on ${startFake().url}`);
