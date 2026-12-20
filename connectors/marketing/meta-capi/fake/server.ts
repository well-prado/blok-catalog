// A fake Meta Conversions API (POST /<version>/<pixelId>/events) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL, pixel id and token: bind them as the metaCapi connection's fields)
// Answers follow the Graph API's documented shape: {events_received, messages, fbtrace_id}, or
// {error: {message, type, code, error_subcode?, fbtrace_id}} with HTTP 400 (Graph answers most errors with 400).
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_PIXEL = "1234567890";
export const FAKE_TOKEN = "fake-meta-capi-access-token";
export const UNKNOWN_PIXEL = "404404";
export const SLOW_PIXEL = "777"; // answers after 1 s: a test sets a short timeoutMs
export const FAKE_TRACE = "AfakeTrace123";

export const graphError = (code: number, message: string, extra: Record<string, unknown> = {}, status = 400) =>
  Response.json({ error: { message, type: code === 190 ? "OAuthException" : "GraphMethodException", code, ...extra, fbtrace_id: FAKE_TRACE } }, { status });

const HEX64 = /^[a-f0-9]{64}$/;

export function startFakeMeta() {
  return startFakeHttp(async (req) => {
    const m = /^\/v\d+\.\d+\/([^/]+)\/events$/.exec(req.path);
    if (!m || req.method !== "POST") return graphError(100, "Unknown path components", {}, 400);
    const body = req.body ?? {};
    if (body.access_token !== FAKE_TOKEN) return graphError(190, "Invalid OAuth access token - Cannot parse access token");
    if (m[1] === SLOW_PIXEL) await Bun.sleep(1000);
    else if (m[1] !== FAKE_PIXEL)
      return graphError(100, `Unsupported post request. Object with ID '${m[1]}' does not exist, cannot be loaded due to missing permissions, or does not support this operation.`, { error_subcode: 33 });
    const data = Array.isArray(body.data) ? body.data : [];
    if (!data.length) return graphError(100, "Invalid parameter", { error_user_msg: "The parameter data is required" });
    for (const e of data) {
      if (!e.event_name || !e.event_time || !e.action_source || !e.user_data)
        return graphError(100, "Invalid parameter", { error_subcode: 2804050, error_user_msg: "event_name, event_time, action_source and user_data are required" });
      for (const k of ["em", "ph", "external_id"])
        for (const v of e.user_data[k] ?? []) if (!HEX64.test(v)) return graphError(100, "Invalid parameter", { error_subcode: 2804019, error_user_msg: `user_data.${k} must be a SHA-256 hash` });
    }
    return Response.json({ events_received: data.length, messages: [], fbtrace_id: FAKE_TRACE });
  });
}

if (import.meta.main) {
  const fake = startFakeMeta();
  console.log(`fake Meta Conversions API on ${fake.url}  (pixelId: ${FAKE_PIXEL}, accessToken: ${FAKE_TOKEN})`);
}
