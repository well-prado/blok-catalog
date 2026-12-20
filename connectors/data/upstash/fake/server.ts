// A fake Upstash Redis REST API on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and token: bind them as the upstash connection's url and token)
// Answers follow Upstash's documented shapes: POST / with the command as a JSON array, `Authorization: Bearer <token>`;
// 200 {"result": ...} on success, 400 {"error": "..."} when a command fails, 401 for a missing or wrong token. It knows
// GET, SET (with EX) and the EVAL script incr@1 sends (INCRBY, then EXPIRE when the key has no expiry), which it emulates
// rather than running Lua.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_TOKEN = "fake-upstash-token";

const err = (status: number, error: string) => Response.json({ error }, { status });

export function startFakeUpstash() {
  const store = new Map<string, { value: string; ttl: number }>(); // ttl -1: none
  const fake = startFakeHttp((req) => {
    if (req.headers.get("authorization") !== `Bearer ${FAKE_TOKEN}`) return err(401, "Unauthorized");
    if (req.method !== "POST" || req.path !== "/") return err(405, "Method Not Allowed");
    const cmd = req.body;
    if (!Array.isArray(cmd) || !cmd.length) return err(400, "ERR failed to parse command");
    const [name, ...args] = cmd.map(String);
    switch (name!.toUpperCase()) {
      case "GET": {
        if (args.length !== 1) return err(400, "ERR wrong number of arguments for 'get' command");
        return Response.json({ result: store.get(args[0]!)?.value ?? null });
      }
      case "SET": {
        if (args.length !== 2 && !(args.length === 4 && args[2]!.toUpperCase() === "EX"))
          return err(400, "ERR syntax error");
        const ttl = args.length === 4 ? Number(args[3]) : -1;
        if (args.length === 4 && !(ttl > 0)) return err(400, "ERR invalid expire time in 'set' command");
        store.set(args[0]!, { value: args[1]!, ttl });
        return Response.json({ result: "OK" });
      }
      case "EVAL": {
        const [script, numKeys, key, ttlArg, byArg = "1"] = args;
        if (!/INCR/.test(script!) || numKeys !== "1") return err(400, "ERR unknown script");
        const cur = store.get(key!) ?? { value: "0", ttl: -1 };
        if (!/^-?\d+$/.test(cur.value)) return err(400, "ERR Error running script: ERR value is not an integer or out of range");
        const next = { value: String(Number(cur.value) + Number(byArg)), ttl: cur.ttl };
        if (Number(ttlArg) > 0 && next.ttl === -1) next.ttl = Number(ttlArg);
        store.set(key!, next);
        return Response.json({ result: Number(next.value) });
      }
      default:
        return err(400, `ERR unknown command '${name}'`);
    }
  });
  return { ...fake, store };
}

if (import.meta.main) {
  const fake = startFakeUpstash();
  console.log(`fake Upstash on ${fake.url}  (token: ${FAKE_TOKEN})`);
}
