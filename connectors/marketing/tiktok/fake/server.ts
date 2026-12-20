// A fake TikTok Events API 2.0 (POST /open_api/v1.3/event/track/) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL, pixel code and token: bind them as the tiktok connection's fields)
// TikTok's Business API answers HTTP 200 with {code, message, request_id, data}: code 0 is success, any other code
// an error (40001 no permission, 40002 a bad parameter, 40100 too many requests, 40104/40105 a missing or wrong
// access token, 5xxxx a TikTok-side failure).
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_PIXEL = "CFAKEPIXEL123";
export const FAKE_TOKEN = "fake-tiktok-access-token";
export const SLOW_PIXEL = "CSLOW"; // answers after 1 s: a test sets a short timeoutMs
export const FAKE_REQUEST_ID = "20261220000000fake";

export const tiktok = (code: number, message: string) => Response.json({ code, message, request_id: FAKE_REQUEST_ID, data: {} });
const HEX64 = /^[a-f0-9]{64}$/;

export function startFakeTiktok() {
  return startFakeHttp(async (req) => {
    if (req.method !== "POST" || req.path !== "/open_api/v1.3/event/track/") return Response.json({ code: 40400, message: "Not Found" }, { status: 404 });
    const token = req.headers.get("access-token");
    if (!token) return tiktok(40104, "Access token is empty.");
    if (token !== FAKE_TOKEN) return tiktok(40105, "Access token is incorrect or has been revoked.");
    const b = req.body ?? {};
    if (b.event_source_id === SLOW_PIXEL) await Bun.sleep(1000);
    else if (b.event_source_id !== FAKE_PIXEL) return tiktok(40002, `event_source_id: pixel ${b.event_source_id} does not exist`);
    if (b.event_source !== "web" || !Array.isArray(b.data) || !b.data.length) return tiktok(40002, "event_source and data are required");
    for (const e of b.data) {
      if (!e.event || !e.event_time) return tiktok(40002, "data.event and data.event_time are required");
      for (const k of ["email", "phone", "external_id"]) if (e.user?.[k] !== undefined && !HEX64.test(e.user[k])) return tiktok(40002, `data.user.${k} must be SHA-256`);
    }
    return tiktok(0, "OK");
  });
}

if (import.meta.main) {
  const fake = startFakeTiktok();
  console.log(`fake TikTok Events API on ${fake.url}  (pixelCode: ${FAKE_PIXEL}, accessToken: ${FAKE_TOKEN})`);
}
