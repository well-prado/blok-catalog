// A fake Amazon SES v2 SendEmail (POST /v2/email/outbound-emails) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and keys: bind them as the ses connection's apiBase and keys)
// It checks the SigV4 signature as SES does, and answers SES's error shape: the x-amzn-ErrorType header and {message}.
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";
import { sign } from "../nodes/v1/ses/lib/sigv4";

export const FAKE_KEY_ID = "AKIDFAKEEXAMPLE";
export const FAKE_SECRET = "fake-ses-secret-key";
export const FAKE_REGION = "us-east-1";
export const UNVERIFIED_FROM = "nobody@unverified.example";
export const SUPPRESSED_TO = "bounced@example.com"; // the account's suppression list refuses it

const refuse = (status: number, type: string, message: string) =>
  Response.json({ message }, { status, headers: { "x-amzn-ErrorType": `${type}:http://internal.amazon.com/coral/com.amazonaws.sesv2/` } });

// Recomputes the signature from what arrived, as SES does.
function signatureProblem(req: Recorded, url: string): Response | null {
  const auth = req.headers.get("authorization") ?? "";
  const m = /^AWS4-HMAC-SHA256 Credential=([^/]+)\/(\d{8})\/([^/]+)\/ses\/aws4_request, SignedHeaders=([^,]+), Signature=([0-9a-f]{64})$/.exec(auth);
  if (!m) return refuse(403, "IncompleteSignatureException", "Authorization header requires 'Credential', 'Signature' and 'SignedHeaders'.");
  if (m[1] !== FAKE_KEY_ID) return refuse(403, "UnrecognizedClientException", "The security token included in the request is invalid.");
  const stamp = req.headers.get("x-amz-date") ?? "";
  const date = new Date(`${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}T${stamp.slice(9, 11)}:${stamp.slice(11, 13)}:${stamp.slice(13, 15)}Z`);
  const names = m[4]!.split(";").filter((n) => n !== "host" && n !== "x-amz-date" && n !== "x-amz-security-token");
  const headers = Object.fromEntries(names.map((n) => [n, req.headers.get(n) ?? ""]));
  const body = req.body === null ? "" : typeof req.body === "string" ? req.body : JSON.stringify(req.body);
  const token = req.headers.get("x-amz-security-token") ?? undefined;
  const again = sign({ method: req.method, url, headers, body, region: m[3]!, service: "ses", date }, { accessKeyId: m[1]!, secretAccessKey: FAKE_SECRET, sessionToken: token });
  if (again.authorization !== auth)
    return refuse(403, "InvalidSignatureException", "The request signature we calculated does not match the signature you provided.");
  return null;
}

export function startFakeSes() {
  let next = 1;
  const fake = startFakeHttp((req) => {
    if (req.method !== "POST" || req.path !== "/v2/email/outbound-emails") return refuse(404, "NotFoundException", "Not Found");
    const bad = signatureProblem(req, `${fake.url}${req.path}`);
    if (bad) return bad;
    const b = req.body ?? {};
    const simple = b.Content?.Simple;
    if (!b.FromEmailAddress || !simple?.Subject?.Data || !(simple.Body?.Text || simple.Body?.Html))
      return refuse(400, "BadRequestException", "Missing required field: FromEmailAddress, Subject or Body.");
    if (!b.Destination?.ToAddresses?.length) return refuse(400, "BadRequestException", "Missing final '@domain'");
    if (String(b.FromEmailAddress).includes(UNVERIFIED_FROM))
      return refuse(400, "MessageRejected", `Email address is not verified. The following identities failed the check in region US-EAST-1: ${UNVERIFIED_FROM}`);
    if (b.Destination.ToAddresses.includes(SUPPRESSED_TO)) return refuse(400, "MessageRejected", "Address is on the account suppression list.");
    if (b.ConfigurationSetName === "missing") return refuse(404, "NotFoundException", "Configuration set <missing> does not exist.");
    return Response.json({ MessageId: `0100018c-fake-${String(next++).padStart(4, "0")}-000000` });
  });
  return fake;
}

if (import.meta.main) {
  const fake = startFakeSes();
  console.log(`fake SES on ${fake.url}  (accessKeyId: ${FAKE_KEY_ID}, secretAccessKey: ${FAKE_SECRET}, region: ${FAKE_REGION})`);
}
