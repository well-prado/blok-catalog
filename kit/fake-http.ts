// The fake-server helper every connector's fake uses: a Bun.serve on a free port of 127.0.0.1 that records every
// request, answers with the connector's own handler, and lets a test script answers first (a status and body, or a
// dropped connection). Connectors import it by relative path; it is never ejected into an app.

export type Recorded = {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Headers;
  body: any; // parsed JSON, else the raw text, else null
};

export type Scripted = {
  method?: string; // any method when absent
  path: string; // "/*/sendMessage": "*" matches one whole segment
  status?: number; // default 200
  headers?: Record<string, string>;
  body?: unknown; // sent as JSON (a string as it is, with a text/ content-type); none when absent
  drop?: boolean; // break the connection: the client loses the answer (Bun's fetch may resend a GET once)
  times?: number; // how many matching requests it answers; default 1
};

export type FakeHttp = {
  url: string;
  requests: Recorded[];
  script: (...answers: Scripted[]) => void;
  requestsTo: (path: string, method?: string) => Recorded[];
  reset: () => void; // forgets requests and unused scripted answers
  stop: () => void;
};

const matches = (pattern: string, path: string) => {
  const want = pattern.split("/");
  const got = path.split("/");
  return want.length === got.length && want.every((w, i) => w === "*" || w === got[i]);
};

const parse = (text: string) => {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

// The client's fetch rejects with ECONNRESET: the request may have acted, and its answer is lost. (An error with a
// reason, or one raised in start(), surfaces as an unhandled error in bun test.)
const dropped = () => new Response(new ReadableStream({ pull: (c) => c.error() }));

export function startFakeHttp(handle: (req: Recorded) => Response | Promise<Response>): FakeHttp {
  const requests: Recorded[] = [];
  let scripted: (Scripted & { used: number })[] = [];
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const url = new URL(req.url);
      const rec: Recorded = {
        method: req.method,
        path: url.pathname,
        query: url.searchParams,
        headers: req.headers,
        body: parse(await req.text()),
      };
      requests.push(rec);
      const s = scripted.find(
        (s) => s.used < (s.times ?? 1) && (!s.method || s.method === rec.method) && matches(s.path, rec.path),
      );
      if (!s) return handle(rec);
      s.used++;
      if (s.drop) return dropped();
      const init = { status: s.status ?? 200, headers: s.headers };
      if (typeof s.body === "string" && init.headers?.["content-type"]?.startsWith("text/")) return new Response(s.body, init);
      return s.body === undefined ? new Response(null, init) : Response.json(s.body, init);
    },
  });
  return {
    url: `http://127.0.0.1:${server.port}`,
    requests,
    script: (...answers) => void scripted.push(...answers.map((a) => ({ ...a, used: 0 }))),
    requestsTo: (path, method) => requests.filter((r) => matches(path, r.path) && (!method || r.method === method)),
    reset: () => {
      requests.length = 0;
      scripted = [];
    },
    stop: () => server.stop(true),
  };
}
