// A fake Amazon SNS Query API (POST / with Action=Publish, form-encoded, SigV4-signed) on the shared fake-http kit, for
// this connector's tests. Run alone: bun fake/server.ts   (prints the apiBase and credentials to bind)
// It checks the request's SigV4 signature by signing the same request again with the fake's secret, and answers in
// SNS's documented XML: <PublishResponse><PublishResult><MessageId>, or <ErrorResponse><Error><Type><Code><Message>.
import { startFakeHttp } from "../../../../kit/fake-http";
import { signV4 } from "../nodes/v1/sns/send-sms/sigv4";

export const FAKE_ACCESS_KEY_ID = "AKIDFAKESNS";
export const FAKE_SECRET = "fake-sns-secret-access-key";
export const FAKE_REGION = "us-east-1";
export const OPTED_OUT_NUMBER = "+15555550199"; // answers 400 InvalidParameter, like a number SNS will not text

export const snsError = (status: number, code: string, message: string, type = "Sender") =>
  new Response(
    `<ErrorResponse xmlns="https://sns.amazonaws.com/doc/2010-03-31/"><Error><Type>${type}</Type><Code>${code}</Code>` +
      `<Message>${message}</Message></Error><RequestId>00000000-0000-0000-0000-000000000000</RequestId></ErrorResponse>`,
    { status, headers: { "content-type": "text/xml" } },
  );

export function startFakeSns() {
  let next = 1;
  const queued: Response[] = []; // XML errors a test scripted, answered first (fake.script answers JSON only)
  const fake = startFakeHttp((req) => {
    const scripted = queued.shift();
    if (scripted) return scripted;
    if (req.method !== "POST" || req.path !== "/") return snsError(404, "NotFound", "Not Found");
    const auth = /^AWS4-HMAC-SHA256 Credential=([^/]+)\/(\d{8})\/([^/]+)\/sns\/aws4_request, SignedHeaders=([^,]+), Signature=([0-9a-f]{64})$/.exec(
      req.headers.get("authorization") ?? "",
    );
    if (!auth) return snsError(403, "MissingAuthenticationToken", "Request is missing Authentication Token");
    if (auth[1] !== FAKE_ACCESS_KEY_ID) return snsError(403, "InvalidClientTokenId", "The security token included in the request is invalid.");
    const body = typeof req.body === "string" ? req.body : "";
    const signed: Record<string, string> = {};
    for (const name of auth[4]!.split(";")) if (!["host", "x-amz-date", "x-amz-security-token"].includes(name)) signed[name] = req.headers.get(name) ?? "";
    const amzDate = req.headers.get("x-amz-date") ?? "";
    const date = new Date(amzDate.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, "$1-$2-$3T$4:$5:$6Z"));
    const again = signV4({
      method: "POST",
      url: `${fake.url}/`,
      headers: signed,
      body,
      service: "sns",
      region: auth[3]!,
      accessKeyId: FAKE_ACCESS_KEY_ID,
      secretAccessKey: FAKE_SECRET,
      sessionToken: req.headers.get("x-amz-security-token") ?? undefined,
      date,
    });
    if (again.authorization !== req.headers.get("authorization"))
      return snsError(403, "SignatureDoesNotMatch", "The request signature we calculated does not match the signature you provided.");
    const form = new URLSearchParams(body);
    if (form.get("Action") !== "Publish" || form.get("Version") !== "2010-03-31") return snsError(400, "InvalidAction", "Unknown action");
    const phone = form.get("PhoneNumber");
    if (!phone || !/^\+[1-9]\d{6,14}$/.test(phone)) return snsError(400, "InvalidParameter", "Invalid parameter: PhoneNumber Reason: invalid phone number");
    if (!form.get("Message")) return snsError(400, "InvalidParameter", "Invalid parameter: Empty message");
    if (phone === OPTED_OUT_NUMBER) return snsError(400, "InvalidParameter", "Invalid parameter: PhoneNumber Reason: the number opted out");
    const id = `00000000-0000-0000-0000-${String(next++).padStart(12, "0")}`;
    return new Response(
      `<PublishResponse xmlns="https://sns.amazonaws.com/doc/2010-03-31/"><PublishResult><MessageId>${id}</MessageId></PublishResult>` +
        `<ResponseMetadata><RequestId>11111111-1111-1111-1111-111111111111</RequestId></ResponseMetadata></PublishResponse>`,
      { headers: { "content-type": "text/xml" } },
    );
  });
  const reset = fake.reset;
  return Object.assign(fake, {
    // The next request answers SNS's XML error with this status and code.
    failNext: (status: number, code: string, message = code, type = "Sender") => void queued.push(snsError(status, code, message, type)),
    reset: () => {
      queued.length = 0;
      reset();
    },
  });
}

if (import.meta.main) {
  const fake = startFakeSns();
  console.log(`fake SNS on ${fake.url}  (accessKeyId: ${FAKE_ACCESS_KEY_ID}, secretAccessKey: ${FAKE_SECRET}, region: ${FAKE_REGION})`);
}
