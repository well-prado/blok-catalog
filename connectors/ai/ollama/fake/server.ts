// A fake Ollama on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the ollama connection's apiBase)
import { asAsked, ollama } from "../../../../kit/fake-chat-stream";
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: message });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["POST", "/api/chat", (req) => {
    const last = req.body.messages.at(-1);
    const usage = { done: true, prompt_eval_count: 4, eval_count: 3 };
    if (req.body.tools && last.role !== "tool") return Response.json({ model: "m1", done_reason: "stop", message: { role: "assistant", content: "", tool_calls: [{ function: { name: req.body.tools[0].function.name, arguments: { q: "x" } } }] }, ...usage });
    const content = req.body.format ? '{"n":1}' : last.role === "tool" ? `tool said: ${last.content}` : `echo: ${last.content}`;
    return Response.json({ model: "m1", done_reason: "stop", message: { role: "assistant", content }, ...usage });
  }],
  ["POST", "/api/embed", () => Response.json({ model: "embeddinggemma", embeddings: [[1, 0], [0, 1]], prompt_eval_count: 2 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => !req.headers.get("authorization") || req.headers.get("authorization") === "Bearer fake-ollama-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? asAsked(ollama, req, route[2](req)) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Ollama on ${startFake().url}`);
