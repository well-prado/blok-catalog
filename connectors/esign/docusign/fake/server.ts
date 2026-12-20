// A fake DocuSign eSignature REST API v2.1 (create an envelope, list envelopes by custom field, read one) on the shared
// fake-http kit. Run alone: bun fake/server.ts   (prints its URL, token and account id to bind as the connection)
// Answers follow DocuSign's documented shapes: {envelopeId, uri, statusDateTime, status}, the envelope resource,
// {resultSetSize, envelopes: [..]}, and errors as {errorCode, message} (DocuSign answers most with 400).
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_TOKEN = "eyJ0eXAi.fake-docusign-token";
export const ACCOUNT_ID = "a1b2c3d4-0000-4000-8000-000000000001";

const refuse = (status: number, errorCode: string, message: string) => Response.json({ errorCode, message }, { status });

export function startFakeDocusign() {
  const envelopes = new Map<string, any>();
  let n = 0;
  const fake = startFakeHttp((req) => {
    if (req.headers.get("authorization") !== `Bearer ${FAKE_TOKEN}`) {
      return refuse(401, "AUTHORIZATION_INVALID_TOKEN", "The access token provided is expired, revoked or malformed.");
    }
    const m = /^\/restapi\/v2\.1\/accounts\/([^/]+)\/envelopes(?:\/([^/]+))?$/.exec(req.path);
    if (!m) return refuse(404, "RESOURCE_NOT_FOUND", "The URL provided does not resolve to a resource.");
    if (decodeURIComponent(m[1]!) !== ACCOUNT_ID) {
      return refuse(400, "USER_DOES_NOT_BELONG_TO_SPECIFIED_ACCOUNT", "The specified User is not a member of the specified Account.");
    }
    if (m[2]) {
      const e = envelopes.get(decodeURIComponent(m[2]));
      if (req.method !== "GET") return refuse(405, "INVALID_REQUEST_PARAMETER", "The method is not allowed.");
      return e ? Response.json(e) : refuse(400, "ENVELOPE_DOES_NOT_EXIST", "The envelope specified either does not exist or you have no rights to it.");
    }
    if (req.method === "GET") {
      if (!req.query.get("from_date")) return refuse(400, "INVALID_REQUEST_PARAMETER", "The request contained at least one invalid parameter. A from_date is required.");
      const [name, ...rest] = (req.query.get("custom_field") ?? "").split("=");
      const value = rest.join("=");
      const found = [...envelopes.values()].filter(
        (e) => !name || e.customFields?.textCustomFields?.some((f: any) => f.name === name && f.value === value),
      );
      return Response.json({ resultSetSize: String(found.length), totalSetSize: String(found.length), envelopes: found });
    }
    if (req.method !== "POST") return refuse(405, "INVALID_REQUEST_PARAMETER", "The method is not allowed.");
    const b = req.body ?? {};
    if (!b.emailSubject) return refuse(400, "ENVELOPE_IS_INCOMPLETE", "The Envelope is not Complete. A Complete Envelope Requires Documents, Recipients, Tabs, and a Subject Line.");
    if (!b.documents?.[0]?.documentBase64) return refuse(400, "ENVELOPE_IS_INCOMPLETE", "The Envelope is not Complete. A Complete Envelope Requires Documents, Recipients, Tabs, and a Subject Line.");
    for (const s of b.recipients?.signers ?? []) {
      if (!/^[^@\s]+@[^@\s]+$/.test(s.email ?? "")) return refuse(400, "INVALID_EMAIL_ADDRESS_FOR_RECIPIENT", "The email address for the recipient is invalid. The recipient Id follows.");
    }
    const envelopeId = `e0000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
    const status = b.status === "sent" ? "sent" : "created";
    envelopes.set(envelopeId, {
      envelopeId,
      status,
      emailSubject: b.emailSubject,
      statusChangedDateTime: "2026-12-20T13:00:00.0000000Z",
      sentDateTime: "2026-12-20T13:00:00.0000000Z",
      envelopeUri: `/envelopes/${envelopeId}`,
      customFields: b.customFields ?? { textCustomFields: [] },
    });
    return Response.json({ envelopeId, uri: `/envelopes/${envelopeId}`, statusDateTime: "2026-12-20T13:00:00.0000000Z", status }, { status: 201 });
  });
  return { ...fake, envelopes };
}

if (import.meta.main) {
  const fake = startFakeDocusign();
  console.log(`fake DocuSign on ${fake.url}  (accessToken: ${FAKE_TOKEN}, accountId: ${ACCOUNT_ID})`);
}
