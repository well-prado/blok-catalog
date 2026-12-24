// A fake Discord on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/guild.ts   (prints its URL; bind it as the discord connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ message, code: 0 });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/channels/10/messages", () => Response.json([{ id: "11", channel_id: "10", author: { id: "5", username: "ada", global_name: "Ada" }, content: "hello", attachments: [{ filename: "a.png", url: "https://cdn/a.png", size: 3 }], timestamp: "2026-12-01T00:00:00Z", edited_timestamp: null }])],
  ["PATCH", "/channels/10/messages/11", () => Response.json({ id: "11", channel_id: "10", author: { id: "5", username: "ada", global_name: "Ada" }, content: "hello", attachments: [{ filename: "a.png", url: "https://cdn/a.png", size: 3 }], timestamp: "2026-12-01T00:00:00Z", edited_timestamp: null })],
  ["DELETE", "/channels/10/messages/11", () => new Response(null, { status: 204 })],
  ["PUT", "/channels/10/messages/11/reactions/party%3A77/@me", () => new Response(null, { status: 204 })],
  ["POST", "/channels/10/messages/11/threads", () => Response.json({ id: "11" })],
  ["POST", "/channels/10/threads", () => Response.json({ id: "12" })],
  ["GET", "/guilds/1/channels", () => Response.json([{ id: "20", name: "dev", type: 0, position: 1, parent_id: "3", topic: "code" }, { id: "3", name: "Work", type: 4, position: 0 }])],
  ["POST", "/guilds/1/channels", () => Response.json({ id: "21", name: "launch", type: 15 })],
  ["GET", "/guilds/1/members/search", () => Response.json([{ user: { id: "5", username: "ada" }, nick: "Ada L", roles: ["8"], joined_at: "2026-12-01T00:00:00Z" }])],
  ["GET", "/guilds/1/roles", () => Response.json([{ id: "8", name: "Buyer", managed: false, position: 2 }])],
  ["PUT", "/guilds/1/members/5/roles/8", () => new Response(null, { status: 204 })],
  ["DELETE", "/guilds/1/members/5/roles/8", () => new Response(null, { status: 204 })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.headers.get("authorization") === "Bot fake-discord-bottoken";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Discord on ${startFake().url}`);
