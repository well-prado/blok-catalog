// A fake Amazon Bedrock on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the bedrock connection's apiBase)
import { asAsked, converse } from "../../../../kit/fake-chat-stream";
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/model/us.amazon.nova-lite-v1:0/converse", (req) => {
    const last = req.body.messages.at(-1).content[0];
    const reply = (stopReason: string, content: unknown[]) => Response.json({ output: { message: { role: "assistant", content } }, stopReason, usage: { inputTokens: 4, outputTokens: 3, totalTokens: 7 } });
    if (req.body.toolConfig && !last.toolResult) return reply("tool_use", [{ toolUse: { toolUseId: "call_1", name: req.body.toolConfig.tools[0].toolSpec.name, input: { q: "x" } } }]);
    return reply("end_turn", [{ text: req.body.outputConfig ? '{"n":1}' : last.toolResult ? `tool said: ${last.toolResult.content[0].text}` : `echo: ${last.text}` }]);
  }],
  ["POST", "/model/amazon.titan-embed-text-v2:0/invoke", () => Response.json({ embedding: [0.1], inputTextTokenCount: 1 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-bedrock-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path.replace(/converse-stream$/, "converse")));
    return route ? asAsked(converse, req, route[2](req)) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Amazon Bedrock on ${startFake().url}`);
