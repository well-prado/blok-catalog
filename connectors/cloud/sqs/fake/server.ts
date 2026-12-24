// A fake Amazon SQS on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the sqs connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ __type: "com.amazonaws#FakeException", message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/", (req) => {
    const answers: Record<string, unknown> = {
      "AmazonSQS.SendMessage": { MessageId: "m1", MD5OfMessageBody: "x" },
      "AmazonSQS.ReceiveMessage": { Messages: [{ MessageId: "m1", ReceiptHandle: "h1", Body: "{}", Attributes: { ApproximateReceiveCount: "2" } }] },
      "AmazonSQS.DeleteMessage": {},
    };
    return Response.json(answers[req.headers.get("x-amz-target")!]);
  }],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => (req.headers.get("authorization") ?? "").startsWith("AWS4-HMAC-SHA256 Credential=fake-sqs-accesskeyid/");

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Amazon SQS on ${startFake().url}`);
