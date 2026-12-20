// nfeio/issue-nfse@1: an NFS-e at NFE.io (POST /v1/companies/:companyId/serviceinvoices). NFE.io queues it: the answer
// is status processing and the workflow polls nfeio/get@1. NFE.io takes no idempotency key, so the invoice carries an
// externalId (the input's, else derived from ctx.stepKey) and a step that has started before sends nothing: it reads
// the invoice by externalId and answers it, or answers maybe_sent with the id external:<externalId>, which get resolves.
import { type Ctx, decimal, EXTERNAL, externalIdFor, fail, message, nfeio, ok, raise, toInvoice } from "../lib/client.ts";

type Address = { street: string; number: string; complement?: string; district: string; cityCode: string; city?: string; state: string; postalCode: string };
type Input = {
  externalId?: string;
  amountCents: number;
  service: { description: string; serviceCode: string; municipalTaxCode?: string; issRate?: number; issWithheld?: boolean };
  customer: { name: string; document: string; email?: string; address?: Address };
  municipalCode?: string;
  issuedAt?: string;
};

const DUPLICATE = /j[aá] existe|already exists|duplicat/i;

function maybeSent(ext: string) {
  return {
    id: EXTERNAL + ext, kind: "nfse" as const, status: "maybe_sent" as const, providerStatus: null, number: null, verificationCode: null,
    accessKey: null, pdfUrl: null, xmlUrl: null, messages: [] as string[], externalId: ext,
  };
}

export default async function execute(input: Input, ctx: Ctx) {
  if (!Number.isInteger(input.amountCents) || input.amountCents < 1) throw fail("invalid_input", "amountCents must be a whole number of centavos, 1 or more");
  const api = nfeio(ctx);
  const ext = externalIdFor(input.externalId, ctx.stepKey);

  if ((ctx.stepStarts ?? 1) > 1) {
    if (!ext) throw fail("invalid_input", "a replayed step needs an externalId to look its invoice up by");
    const found = await api.read(EXTERNAL + ext);
    return found ? toInvoice(found) : maybeSent(ext);
  }

  const doc = input.customer.document.replace(/\D/g, "");
  const a = input.customer.address;
  const s = input.service;
  const body = {
    cityServiceCode: s.municipalTaxCode ?? s.serviceCode,
    federalServiceCode: s.municipalTaxCode ? s.serviceCode : undefined,
    description: s.description,
    servicesAmount: decimal(input.amountCents),
    issRate: s.issRate === undefined ? undefined : s.issRate / 100, // NFE.io takes the rate as a fraction
    externalId: ext,
    issuedOn: input.issuedAt,
    borrower: {
      type: doc.length === 14 ? "LegalEntity" : "NaturalPerson",
      name: input.customer.name,
      federalTaxNumber: Number(doc),
      email: input.customer.email,
      address: a && {
        country: "BRA", postalCode: a.postalCode, street: a.street, number: a.number, additionalInformation: a.complement,
        district: a.district, city: { code: a.cityCode, name: a.city }, state: a.state,
      },
    },
  };
  const r = await api.call("POST", "", body);
  if (ok(r)) {
    if (r.body?.id) return toInvoice(r.body);
    const id = r.location?.split("/").filter(Boolean).pop();
    if (id) return toInvoice({ id, externalId: ext ?? null });
    if (ext) return { ...maybeSent(ext), status: "processing" as const };
    throw fail("upstream_unavailable", `NFE.io answered HTTP ${r.status} without the invoice's id`);
  }
  if (r.status === 400 && ext && DUPLICATE.test(message(r))) {
    const found = await api.read(EXTERNAL + ext);
    if (found) return toInvoice(found);
  }
  raise(r);
}
