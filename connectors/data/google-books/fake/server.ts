// A fake Google Books on the shared fake-http kit: the answers its public documentation shows, for the calls the nodes make.
// Run alone: bun fake/server.ts   (prints its URL; bind it as the google-books connection's apiBase)
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

// The service's own error shape.
export const refusal = (status: number, message: string): unknown => ({ error: { code: status, message, status: "FAKE" } });

// [method, path ("*" is one segment), answer]
const ROUTES: [string, string, (req: Recorded) => Response][] = [
  ["GET", "/volumes", () => Response.json({ kind: "books#volumes", totalItems: 1, items: [{ id: "b1", volumeInfo: { title: "Emma", authors: ["Jane Austen"], publisher: "Penguin", publishedDate: "2003", industryIdentifiers: [{ type: "ISBN_10", identifier: "0141439580" }, { type: "ISBN_13", identifier: "9780141439587" }], pageCount: 474, categories: ["Fiction"], language: "en", imageLinks: { thumbnail: "http://books.google.com/x" }, infoLink: "http://books.google.com/b1" } }] })],
  ["GET", "/volumes/b1", () => Response.json({ id: "b1", volumeInfo: { title: "Emma", authors: ["Jane Austen"], publisher: "Penguin", publishedDate: "2003", industryIdentifiers: [{ type: "ISBN_10", identifier: "0141439580" }, { type: "ISBN_13", identifier: "9780141439587" }], pageCount: 474, categories: ["Fiction"], language: "en", imageLinks: { thumbnail: "http://books.google.com/x" }, infoLink: "http://books.google.com/b1" } })],
];

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i] || w === decodeURIComponent(got[i]!));
};

const authorized = (req: Recorded) => req.query.get("key") === "fake-google-books-apikey";

export function startFake() {
  return startFakeHttp((req) => {
    if (!authorized(req)) return Response.json(refusal(401, "bad credentials"), { status: 401 });
    const route = ROUTES.find(([method, path]) => method === req.method && matches(path, req.path));
    return route ? route[2](req) : Response.json(refusal(404, "not found"), { status: 404 });
  });
}

if (import.meta.main) console.log(`fake Google Books on ${startFake().url}`);
