// clicksign/send@1 (implements esign/send@1): builds and starts a Clicksign API v3 envelope in several calls: create the
// envelope (its metadata holds ctx.stepKey), add the document, add each signer with two requirements (sign the
// document; authenticate by email), then activate it (status running), which emails the signers.
// Clicksign takes no idempotency key. A step that has started before (ctx.stepStarts > 1) first looks for the envelope
// it made, by name and the stepKey in its metadata: one already activated is answered as it is (nothing is sent twice);
// a draft left half built is deleted (a draft was never sent to anyone) and the envelope is built again.
// A refusal or an outage before activation deletes the draft it made, best effort.
import { clicksign, fail, mimeOf, STATUS, token, type ClicksignCtx, type Status } from "../lib/client.ts";

type Signer = { name: string; email: string; phone?: string };
type Input = {
  document: { filename: string; contentBase64: string };
  signers: Signer[];
  name?: string;
  message?: string;
  deadline?: string;
  locale?: "pt-BR" | "en-US" | "es-MX";
};
type Output = { envelopeId: string; status: Status; providerStatus: string };

const rel = (type: string, id: string) => ({ data: { type, id } });
const answer = (id: string, providerStatus: string): Output => ({ envelopeId: id, status: STATUS[providerStatus] ?? "sent", providerStatus });

async function previous(ctx: ClicksignCtx, name: string): Promise<Output | null> {
  const q = new URLSearchParams({ "filter[name]": name, sort: "-created" });
  const list = await clicksign(ctx, "GET", `/api/v3/envelopes?${q}`);
  const mine = (list?.data ?? []).find((e: any) => e?.attributes?.metadata?.blok_step_key === ctx.stepKey);
  if (!mine) return null;
  if (mine.attributes.status !== "draft") return answer(mine.id, mine.attributes.status);
  await clicksign(ctx, "DELETE", `/api/v3/envelopes/${encodeURIComponent(mine.id)}`);
  return null;
}

async function fill(ctx: ClicksignCtx, path: string, input: Input) {
  const doc = await clicksign(ctx, "POST", `${path}/documents`, {
    body: {
      data: {
        type: "documents",
        attributes: { filename: input.document.filename, content_base64: `data:${mimeOf(input.document.filename)};base64,${input.document.contentBase64}` },
      },
    },
  });
  const documentId = doc.data.id;
  for (const s of input.signers) {
    const signer = await clicksign(ctx, "POST", `${path}/signers`, {
      body: {
        data: {
          type: "signers",
          attributes: {
            name: s.name,
            email: s.email,
            ...(s.phone ? { phone_number: s.phone } : {}),
            has_documentation: false,
            refusable: true,
            communicate_events: { signature_request: "email", signature_reminder: "email", document_signed: "email" },
          },
        },
      },
    });
    const relationships = { document: rel("documents", documentId), signer: rel("signers", signer.data.id) };
    for (const attributes of [{ action: "agree", role: "sign" }, { action: "provide_evidence", auth: "email" }]) {
      await clicksign(ctx, "POST", `${path}/requirements`, { body: { data: { type: "requirements", attributes, relationships } } });
    }
  }
}

export default async function execute(input: Input, ctx: ClicksignCtx): Promise<Output> {
  token(ctx);
  if (!input.signers?.length) throw fail("invalid_input", "signers needs at least one signer");
  const name = input.name ?? input.document.filename;
  if ((ctx.stepStarts ?? 1) > 1 && ctx.stepKey) {
    const found = await previous(ctx, name);
    if (found) return found;
  }

  const envelope = await clicksign(ctx, "POST", "/api/v3/envelopes", {
    body: {
      data: {
        type: "envelopes",
        attributes: {
          name,
          ...(input.locale ? { locale: input.locale } : {}),
          auto_close: true,
          block_after_refusal: true,
          ...(input.message ? { default_message: input.message } : {}),
          ...(input.deadline ? { deadline_at: input.deadline } : {}),
          ...(ctx.stepKey ? { metadata: { blok_step_key: ctx.stepKey } } : {}),
        },
      },
    },
    maybe: "; a draft envelope may have been created (never sent): retry the step",
  });
  const id: string = envelope.data.id;
  const path = `/api/v3/envelopes/${encodeURIComponent(id)}`;
  try {
    await fill(ctx, path, input);
  } catch (e) {
    await clicksign(ctx, "DELETE", path).catch(() => {}); // a draft nobody was sent: do not leave it behind
    throw e;
  }
  const active = await clicksign(ctx, "PATCH", path, {
    body: { data: { id, type: "envelopes", attributes: { status: "running" } } },
    maybe: `; envelope ${id} may have been activated and sent: retry the step, it finds it`,
  });
  return answer(id, active?.data?.attributes?.status ?? "running");
}
