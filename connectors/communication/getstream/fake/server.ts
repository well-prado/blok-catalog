// A fake Stream Chat on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the getstream connection's apiBase)
import { createHmac } from "node:crypto";
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ code: 4, message, StatusCode: status, duration: "1ms" });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/channels/*/order-42/message", () => Response.json({message: {id: "run_1:step"}, duration: "5ms"}, { status: 201 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

// Stream's server token: a JWT over { server: true } signed with the app's secret.
const signed = (token: string) => {
  const [h, p, s] = token.split(".");
  const right = createHmac("sha256", "fake-stream-secret").update(`${h}.${p}`).digest("base64url");
  return s === right && JSON.parse(Buffer.from(p!, "base64url").toString()).server === true;
};
const authorized = (req: Recorded) => signed(req.headers.get("authorization") ?? "") && req.headers.get("stream-auth-type") === "jwt" && req.query.get("api_key") === "app-key";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Stream Chat on ${startFake().url}`);
