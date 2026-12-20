// A fake Microsoft Graph (events and sendMail) and identity platform token endpoint, on the shared fake-http kit.
// Run alone: bun fake/server.ts   (prints its URL: bind it as the msgraph connection's apiBase and authBase)
// Answers follow the documented shapes: the token endpoint's {access_token, expires_in} or {error, error_description},
// Graph's event resource, sendMail's 202 with no body, and errors as {error: {code, message}}.
import { startFakeHttp } from "../../../../kit/fake-http";

export const TENANT = "contoso.onmicrosoft.com";
export const CLIENT_ID = "11111111-2222-3333-4444-555555555555";
export const CLIENT_SECRET = "fake~client~secret~value";
export const APP_TOKEN = "eyJ0eXAi.fake-app-token";
export const USER_TOKEN = "eyJ0eXAi.fake-delegated-token";
export const NO_PERMISSION_TOKEN = "eyJ0eXAi.fake-token-without-permissions";
export const USER = "ana@contoso.com";
export const JOIN_URL = "https://teams.microsoft.com/l/meetup-join/19%3ameeting_fake%40thread.v2/0";

const refuse = (status: number, code: string, message: string) => Response.json({ error: { code, message } }, { status });

export function startFakeGraph() {
  const byTransaction = new Map<string, any>();
  const sent: any[] = [];
  let n = 0;
  const fake = startFakeHttp((req) => {
    if (req.method === "POST" && /^\/[^/]+\/oauth2\/v2\.0\/token$/.test(req.path)) {
      const tenant = decodeURIComponent(req.path.split("/")[1]!);
      const form = new URLSearchParams(typeof req.body === "string" ? req.body : "");
      if (tenant !== TENANT) {
        return Response.json({ error: "invalid_request", error_description: `AADSTS90002: Tenant '${tenant}' not found.` }, { status: 400 });
      }
      if (form.get("grant_type") !== "client_credentials" || form.get("scope") !== "https://graph.microsoft.com/.default") {
        return Response.json({ error: "invalid_request", error_description: "AADSTS900144: The request body must contain grant_type and scope." }, { status: 400 });
      }
      if (form.get("client_id") !== CLIENT_ID || form.get("client_secret") !== CLIENT_SECRET) {
        return Response.json(
          { error: "invalid_client", error_description: "AADSTS7000215: Invalid client secret provided.\r\nTrace ID: fake" },
          { status: 401 },
        );
      }
      return Response.json({ token_type: "Bearer", expires_in: 3599, ext_expires_in: 3599, access_token: APP_TOKEN });
    }

    const auth = req.headers.get("authorization");
    if (auth === `Bearer ${NO_PERMISSION_TOKEN}`) return refuse(403, "ErrorAccessDenied", "Access is denied. Check credentials and try again.");
    if (auth !== `Bearer ${APP_TOKEN}` && auth !== `Bearer ${USER_TOKEN}`) {
      return refuse(401, "InvalidAuthenticationToken", "IDX14100: JWT is not well formed.");
    }
    const m = /^\/v1\.0\/(?:me|users\/([^/]+))\/(events|sendMail)$/.exec(req.path);
    if (!m || req.method !== "POST") return refuse(400, "BadRequest", `Resource not found for the segment '${req.path}'.`);
    if (m[1] === undefined && auth === `Bearer ${APP_TOKEN}`) {
      return refuse(400, "BadRequest", "/me request is only valid with delegated authentication flow.");
    }
    const user = m[1] === undefined ? USER : decodeURIComponent(m[1]);
    if (user !== USER) return refuse(404, "ErrorInvalidUser", `The requested user '${user}' is invalid.`);
    const b = req.body ?? {};

    if (m[2] === "sendMail") {
      if (!b.message?.toRecipients?.length) return refuse(400, "ErrorInvalidRecipients", "At least one recipient is not valid.");
      sent.push(b);
      return new Response(null, { status: 202 });
    }

    if (!b.subject || !b.start?.dateTime || !b.end?.dateTime) return refuse(400, "ErrorInvalidRequest", "Your request can't be completed.");
    if (b.transactionId && byTransaction.has(b.transactionId)) return Response.json(byTransaction.get(b.transactionId), { status: 201 });
    const tz = /outlook\.timezone="([^"]+)"/.exec(req.headers.get("prefer") ?? "")?.[1] ?? "UTC";
    const id = `AAMkAGI2TG93AAA${++n}=`;
    const event = {
      "@odata.context": `https://graph.microsoft.com/v1.0/$metadata#users('${user}')/events/$entity`,
      id,
      iCalUId: `040000008200E00074C5B7101A82E0080000000${n}`,
      webLink: `https://outlook.office365.com/owa/?itemid=${encodeURIComponent(id)}&exvsurl=1&path=/calendar/item`,
      subject: b.subject,
      start: { dateTime: `${b.start.dateTime}.0000000`, timeZone: tz },
      end: { dateTime: `${b.end.dateTime}.0000000`, timeZone: tz },
      isOnlineMeeting: Boolean(b.isOnlineMeeting),
      onlineMeeting: b.isOnlineMeeting ? { joinUrl: JOIN_URL } : null,
      transactionId: b.transactionId ?? null,
    };
    if (b.transactionId) byTransaction.set(b.transactionId, event);
    return Response.json(event, { status: 201 });
  });
  return { ...fake, sent, byTransaction };
}

if (import.meta.main) {
  const fake = startFakeGraph();
  console.log(`fake Microsoft Graph on ${fake.url}  (tenant ${TENANT}, client ${CLIENT_ID}, secret ${CLIENT_SECRET})`);
}
