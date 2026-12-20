// A fake Google Ads API (REST customers/{id}:uploadClickConversions) and Google OAuth token endpoint (POST /token) on
// the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and fake credentials: bind them as the googleAds connection's fields)
// Answers follow Google's documented shapes: success {results: [{gclid, conversionAction, conversionDateTime}], jobId};
// with partialFailure, a refused conversion answers 200 with an empty result and {partialFailureError: {code, message,
// details: [GoogleAdsFailure {errors: [{errorCode: {conversionUploadError: ".."}, message}]}]}}; a request error answers
// {error: {code, message, status, details: [GoogleAdsFailure]}}. The token endpoint answers {access_token, expires_in}
// or 400 {error: "invalid_grant"}.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE = {
  developerToken: "fake-developer-token",
  customerId: "1234567890",
  conversionAction: "customers/1234567890/conversionActions/555",
  clientId: "fake-client-id.apps.googleusercontent.com",
  clientSecret: "fake-client-secret",
  refreshToken: "fake-refresh-token",
  accessToken: "fake-access-token",
};
export const UNKNOWN_CLICK = "gclid-unknown"; // CLICK_NOT_FOUND
export const BAD_CLICK = "gclid-bad"; // UNPARSEABLE_GCLID
export const SLOW_CUSTOMER = "7777777777"; // answers after 1 s: a test sets a short timeoutMs
const FAILURE = "type.googleapis.com/google.ads.googleads.v26.errors.GoogleAdsFailure";

export const adsError = (status: number, grpc: string, errorCode: Record<string, string>, message: string) =>
  Response.json({ error: { code: status, message, status: grpc, details: [{ "@type": FAILURE, errors: [{ errorCode, message }], requestId: "fake-req" }] } }, { status });

const partial = (code: string, message: string) => ({
  partialFailureError: {
    code: 3,
    message: `${message}, at conversions[0]`,
    details: [{ "@type": FAILURE, errors: [{ errorCode: { conversionUploadError: code }, message, location: { fieldPathElements: [{ fieldName: "conversions", index: 0 }] } }], requestId: "fake-req" }],
  },
  results: [{}],
  jobId: "9001",
});

export function startFakeGoogleAds() {
  const uploaded = new Set<string>(); // gclid|action|time already recorded: Google refuses it again
  let issued = 0;
  const fake = startFakeHttp(async (req) => {
    if (req.path === "/token" && req.method === "POST") {
      const f = new URLSearchParams(typeof req.body === "string" ? req.body : "");
      if (f.get("grant_type") !== "refresh_token" || f.get("client_id") !== FAKE.clientId || f.get("client_secret") !== FAKE.clientSecret)
        return Response.json({ error: "invalid_client", error_description: "The OAuth client was not found." }, { status: 401 });
      if (f.get("refresh_token") !== FAKE.refreshToken)
        return Response.json({ error: "invalid_grant", error_description: "Token has been expired or revoked." }, { status: 400 });
      issued++;
      return Response.json({ access_token: `${FAKE.accessToken}-${issued}`, expires_in: 3599, token_type: "Bearer", scope: "https://www.googleapis.com/auth/adwords" });
    }
    const m = /^\/v(\d+)\/customers\/(\d+):uploadClickConversions$/.exec(req.path);
    if (!m || req.method !== "POST") return Response.json({ error: { code: 404, message: "Not Found", status: "NOT_FOUND" } }, { status: 404 });
    const auth = req.headers.get("authorization") ?? "";
    if (!auth.startsWith(`Bearer ${FAKE.accessToken}`))
      return adsError(401, "UNAUTHENTICATED", { authenticationError: "OAUTH_TOKEN_INVALID" }, "Request had invalid authentication credentials.");
    if (req.headers.get("developer-token") !== FAKE.developerToken)
      return adsError(401, "UNAUTHENTICATED", { authenticationError: "DEVELOPER_TOKEN_INVALID" }, "The developer token is not valid.");
    if (m[2] === SLOW_CUSTOMER) await Bun.sleep(1000);
    else if (m[2] !== FAKE.customerId)
      return adsError(403, "PERMISSION_DENIED", { authorizationError: "USER_PERMISSION_DENIED" }, "User doesn't have permission to access customer.");
    const body = req.body ?? {};
    if (body.partialFailure !== true) return adsError(400, "INVALID_ARGUMENT", { requestError: "INVALID_INPUT" }, "partialFailure must be true for this fake.");
    const c = body.conversions?.[0];
    if (!c?.conversionAction || !c?.conversionDateTime || !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d[+-]\d\d:\d\d$/.test(c.conversionDateTime))
      return adsError(400, "INVALID_ARGUMENT", { fieldError: "REQUIRED" }, "conversionAction and conversionDateTime (yyyy-mm-dd hh:mm:ss+hh:mm) are required.");
    const click = c.gclid ?? c.gbraid ?? c.wbraid;
    if (c.gclid === BAD_CLICK) return Response.json(partial("UNPARSEABLE_GCLID", "The click ID could not be decoded."));
    if (c.gclid === UNKNOWN_CLICK) return Response.json(partial("CLICK_NOT_FOUND", "The click wasn't found."));
    if (c.conversionAction !== FAKE.conversionAction) return Response.json(partial("NO_CONVERSION_ACTION_FOUND", "The conversion action was not found."));
    const key = `${click}|${c.conversionAction}|${c.conversionDateTime}`;
    if (uploaded.has(key)) return Response.json(partial("CLICK_CONVERSION_ALREADY_EXISTS", "This conversion has already been uploaded."));
    if (!body.validateOnly) uploaded.add(key);
    return Response.json({ results: [{ gclid: c.gclid, gbraid: c.gbraid, wbraid: c.wbraid, conversionAction: c.conversionAction, conversionDateTime: c.conversionDateTime }], jobId: "9001" });
  });
  return { ...fake, partial, forget: () => uploaded.clear() };
}

if (import.meta.main) {
  const fake = startFakeGoogleAds();
  console.log(`fake Google Ads + OAuth on ${fake.url}  (bind as apiBase; credentials: ${JSON.stringify(FAKE)})`);
}
