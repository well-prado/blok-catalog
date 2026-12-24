// A fake AWS IAM on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the aws-iam connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// Every action is a POST to one path: the Action field picks the answer.
const USER = (name: string) => `<UserName>${name}</UserName><UserId>AIDA1</UserId><Arn>arn:aws:iam::123456789012:user/${name}</Arn><Path>/</Path><CreateDate>2026-01-01T00:00:00Z</CreateDate>`;
const GROUP = "<GroupName>devs</GroupName><GroupId>AGPA1</GroupId><Arn>arn:aws:iam::123456789012:group/devs</Arn><Path>/</Path><CreateDate>2026-01-01T00:00:00Z</CreateDate>";
const act = (req: Recorded) => {
  const f = new URLSearchParams(req.body);
  const action = f.get("Action")!;
  const more = "<IsTruncated>true</IsTruncated><Marker>m2</Marker>";
  const results: Record<string, string> = {
    ListUsers: `<Users><member>${USER("ada")}</member><member>${USER("bob")}</member></Users>${more}`,
    ListGroups: `<Groups><member>${GROUP}</member></Groups><IsTruncated>false</IsTruncated>`,
    ListGroupsForUser: `<Groups><member>${GROUP}</member></Groups><IsTruncated>false</IsTruncated>`,
    GetUser: `<User>${USER(f.get("UserName")!)}</User>`, CreateUser: `<User>${USER(f.get("UserName")!)}</User>`,
  };
  return new Response(`<${action}Response xmlns="https://iam.amazonaws.com/doc/2010-05-08/"><${action}Result>${results[action] ?? ""}</${action}Result></${action}Response>`, { headers: { "content-type": "text/xml" } });
};

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => (`<ErrorResponse><Error><Type>Sender</Type><Code>Status${status}</Code><Message>${message}</Message></Error></ErrorResponse>`);

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/", (req) => act(req)],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => /^AWS4-HMAC-SHA256 Credential=fake-aws-iam-accesskeyid\/\d{8}\/us-east-1\/iam\/aws4_request, SignedHeaders=accept;content-type;host;x-amz-date, Signature=[\da-f]{64}$/.test(req.headers.get("authorization") ?? "");

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake AWS IAM on ${startFake().url}`);
