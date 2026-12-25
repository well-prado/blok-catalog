// A fake Vercel AI Gateway on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the vercel-ai-gateway connection's apiBase)
import { asAsked, completions } from "../../../../kit/fake-chat-stream";
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { message, type: "fake", code: null } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/chat/completions", (req) => {
    const last = req.body.messages.at(-1);
    if (req.body.tools && last.role !== "tool") return Response.json({ id: "c1", model: "m1", choices: [{ index: 0, finish_reason: "tool_calls", message: { role: "assistant", content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: req.body.tools[0].function.name, arguments: '{"q":"x"}' } }] } }], usage: { prompt_tokens: 4, completion_tokens: 3, total_tokens: 7 } });
    const content = req.body.response_format ? '{"n":1}' : last.role === "tool" ? `tool said: ${last.content}` : `echo: ${last.content}`;
    return Response.json({ id: "c1", model: "m1", choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content } }], usage: { prompt_tokens: 4, completion_tokens: 3, total_tokens: 7 } });
  }],
  ["POST", "/embeddings", () => Response.json({ data: [{ index: 1, embedding: [0, 1] }, { index: 0, embedding: [1, 0] }], usage: { prompt_tokens: 2 } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bearer fake-vercel-ai-gateway-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? asAsked(completions, req, route[2](req)) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Vercel AI Gateway on ${startFake().url}`);
