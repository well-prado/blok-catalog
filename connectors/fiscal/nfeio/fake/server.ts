// A fake NFE.io API v1 service invoices (issue, read by id or externalId, PDF/XML, cancel) on the shared fake-http kit.
// Run alone: bun fake/server.ts   (prints its URL, key and company: bind them as the nfeio connection's apiBase, apiKey
// and companyId)
// Answers follow NFE.io's documented shapes: the key in the Authorization header, money in reais (decimal), issuing and
// cancelling queued (202, flowStatus WaitingCalculateTaxes / WaitingSendCancel) and finished later, an externalId sent
// again refused with 400 "já existe", errors as {message}, PDF and XML as a redirect to the file.
// issue(id) / failIssue(id) / finishCancel(id) stand for the city hall; locationOnly() makes the next create answer
// 202 with only a Location header; loseNextAnswer() acts, then drops the connection.
import { startFakeHttp, type Recorded } from "../../../../kit/fake-http";

export const FAKE_KEY = "fake-nfeio-key-0123";
export const FAKE_COMPANY = "co_fake_0001";
type Obj = Record<string, any>;

const refuse = (status: number, message: string) => Response.json({ message }, { status });
const dropped = () => new Response(new ReadableStream({ pull: (c) => c.error() }));

export function startFakeNfeio() {
  let seq = 0;
  let loseNext = false;
  let locationNext = false;
  const invoices = new Map<string, Obj>();
  const byExternal = (ext: string) => [...invoices.values()].find((i) => i.externalId === ext);

  function create(b: Obj) {
    const br = b.borrower ?? {};
    if (!b.cityServiceCode) return refuse(400, "cityServiceCode is required");
    if (!b.description) return refuse(400, "description is required");
    if (!(Number(b.servicesAmount) > 0)) return refuse(400, "servicesAmount must be greater than zero");
    if (!br.name || typeof br.federalTaxNumber !== "number") return refuse(400, "borrower.name and borrower.federalTaxNumber are required");
    if (b.externalId && byExternal(b.externalId)) return refuse(400, `externalId ${b.externalId} já existe`);
    const id = `inv_${String(++seq).padStart(8, "0")}`;
    const inv = {
      id, environment: "Development", flowStatus: "WaitingCalculateTaxes", flowMessage: null, status: "Created",
      externalId: b.externalId ?? null, number: null, checkCode: null, rpsNumber: seq, rpsSerialNumber: "IO",
      cityServiceCode: b.cityServiceCode, federalServiceCode: b.federalServiceCode ?? null, description: b.description,
      servicesAmount: Number(b.servicesAmount), issuedOn: b.issuedOn ?? null, borrower: br, sent: b,
    };
    invoices.set(id, inv);
    if (locationNext) {
      locationNext = false;
      return new Response(null, { status: 202, headers: { location: `${http.url}/v1/companies/${FAKE_COMPANY}/serviceinvoices/${id}` } });
    }
    return Response.json(view(inv), { status: 202 });
  }

  const view = (inv: Obj) => {
    const { sent: _, ...rest } = inv;
    return rest;
  };

  function cancel(inv: Obj) {
    if (inv.flowStatus !== "Issued") return refuse(400, `Invoice in status ${inv.flowStatus} cannot be cancelled`);
    inv.flowStatus = "WaitingSendCancel";
    return Response.json(view(inv), { status: 202 });
  }

  function route(req: Recorded): Response {
    const m = /^\/v1\/companies\/([^/]+)\/serviceinvoices(?:\/([^/]+))?(?:\/([^/]+))?$/.exec(req.path);
    if (!m) return refuse(404, "Not found");
    const [, company, a, b] = m;
    if (company !== FAKE_COMPANY) return refuse(404, "Company not found");
    if (!a && req.method === "POST") return create(req.body && typeof req.body === "object" ? req.body : {});
    if (a === "external" && b && req.method === "GET") {
      const inv = byExternal(decodeURIComponent(b));
      return inv ? Response.json(view(inv)) : refuse(404, "ServiceInvoice not found");
    }
    const inv = a ? invoices.get(a) : undefined;
    if (!inv) return refuse(404, "ServiceInvoice not found");
    if (!b && req.method === "GET") return Response.json(view(inv));
    if (!b && req.method === "DELETE") return cancel(inv);
    if ((b === "pdf" || b === "xml") && req.method === "GET") {
      if (inv.flowStatus !== "Issued" && inv.flowStatus !== "Cancelled") return refuse(404, "Document not available");
      return new Response(null, { status: 302, headers: { location: `https://files.nfe.fake.test/${inv.id}.${b}` } });
    }
    return refuse(405, "Method not allowed");
  }

  const http = startFakeHttp((req) => {
    if (req.headers.get("authorization") !== FAKE_KEY) return refuse(401, "Unauthorized");
    const res = route(req);
    if (loseNext) {
      loseNext = false;
      return dropped();
    }
    return res;
  });

  const must = (id: string) => {
    const inv = invoices.get(id);
    if (!inv) throw new Error(`no invoice ${id}`);
    return inv;
  };

  return {
    ...http,
    invoices,
    sent: (id: string) => invoices.get(id)?.sent,
    issue: (id: string) => Object.assign(must(id), { flowStatus: "Issued", status: "Issued", number: 1000 + seq, checkCode: `CK${id.slice(-4)}` }),
    failIssue: (id: string) => Object.assign(must(id), { flowStatus: "IssueFailed", status: "Error", flowMessage: "Código de serviço inválido para o município" }),
    finishCancel: (id: string) => Object.assign(must(id), { flowStatus: "Cancelled", status: "Cancelled" }),
    locationOnly: () => void (locationNext = true),
    // The next API request is carried out, then its answer is lost: the client sees a dropped connection.
    loseNextAnswer: () => void (loseNext = true),
    reset: () => {
      http.reset();
      invoices.clear();
      loseNext = false;
      locationNext = false;
      seq = 0;
    },
  };
}

if (import.meta.main) {
  const fake = startFakeNfeio();
  console.log(`fake NFE.io on ${fake.url}/v1  (api key: ${FAKE_KEY}, company: ${FAKE_COMPANY})`);
}
