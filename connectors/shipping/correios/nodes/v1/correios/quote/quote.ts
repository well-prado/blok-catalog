// correios/quote@1: price and delivery time of Correios services for one object between two CEPs, through the CWS
// API: GET /preco/v1/nacional/{coProduto} and GET /prazo/v1/nacional/{coProduto} for each service, joined. A
// service Correios cannot quote for this object comes back with its reason in error. A read.
import { brlToCents, correios, type Ctx, fail, said, statusError } from "../lib/client.ts";

type Input = {
  from: { postalCode: string };
  to: { postalCode: string };
  weightGrams: number;
  heightCm: number;
  widthCm: number;
  lengthCm: number;
  objectType?: "envelope" | "package" | "roll";
  services?: string[];
};
type Quote = { serviceId: string; carrier: "Correios"; service: string; priceCents?: number; currency: "BRL"; deliveryDays?: number; error?: string };
type Output = { quotes: Quote[] };

const NAMES: Record<string, string> = {
  "03220": "SEDEX",
  "03298": "PAC",
  "04162": "SEDEX",
  "04669": "PAC",
  "03140": "SEDEX 12",
  "03158": "SEDEX 10",
  "04227": "Mini Envios",
};
const TYPES = { envelope: "1", package: "2", roll: "3" } as const;

const cep = (name: string, v: unknown) => {
  const c = typeof v === "string" ? v.replace(/\D/g, "") : "";
  if (c.length !== 8) throw fail("invalid_input", `${name} must be a CEP of 8 digits`);
  return c;
};

function validate(input: Input) {
  if (!Number.isInteger(input.weightGrams) || input.weightGrams <= 0 || input.weightGrams > 30_000) throw fail("invalid_input", "weightGrams must be a whole number from 1 to 30000");
  for (const k of ["heightCm", "widthCm", "lengthCm"] as const)
    if (typeof input[k] !== "number" || !(input[k] > 0) || input[k] > 200) throw fail("invalid_input", `${k} must be from 0 to 200`);
  const services = input.services ?? ["03220", "03298"];
  if (!services.length || services.length > 10 || !services.every((s) => /^\d{5}$/.test(s))) throw fail("invalid_input", "services must be 1 to 10 product codes of 5 digits (03220 SEDEX, 03298 PAC)");
  return services;
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const api = correios(ctx);
  const from = cep("from.postalCode", input.from?.postalCode);
  const to = cep("to.postalCode", input.to?.postalCode);
  const services = validate(input);
  const token = await api.token(); // once, before the parallel calls

  const price = new URLSearchParams({
    cepOrigem: from,
    cepDestino: to,
    psObjeto: String(input.weightGrams),
    tpObjeto: TYPES[input.objectType ?? "package"],
    comprimento: String(input.lengthCm),
    largura: String(input.widthCm),
    altura: String(input.heightCm),
    ...(token.contract ? { nuContrato: token.contract } : {}),
    ...(token.dr !== undefined ? { nuDR: String(token.dr) } : {}),
  });
  const time = new URLSearchParams({ cepOrigem: from, cepDestino: to });
  // Every call settles before the node answers or fails: none is left running after it.
  const quotes = await all(
    services.map(async (co): Promise<Quote> => {
      const [p, t] = await all([api.get(`/preco/v1/nacional/${co}?${price}`), api.get(`/prazo/v1/nacional/${co}?${time}`)]);
      for (const res of [p, t]) if (res.status === 401 || res.status === 403 || res.status === 429 || res.status >= 500) throw statusError(res, "the quote");
      const q: Quote = { serviceId: co, carrier: "Correios", service: NAMES[co] ?? co, currency: "BRL" };
      if (p.status >= 300) return { ...q, error: said(p.body, p.status) };
      const cents = brlToCents(p.body?.pcFinal);
      if (cents === undefined) return { ...q, error: "Correios answered without a price" };
      q.priceCents = cents;
      if (t.status < 300 && Number.isInteger(Number(t.body?.prazoEntrega))) q.deliveryDays = Number(t.body.prazoEntrega);
      return q;
    }),
  );
  return { quotes };
}

// Promise.all that waits for every promise before it rejects.
async function all<T>(ps: Promise<T>[]): Promise<T[]> {
  const settled = await Promise.allSettled(ps);
  const failed = settled.find((r) => r.status === "rejected");
  if (failed) throw (failed as PromiseRejectedResult).reason;
  return settled.map((r) => (r as PromiseFulfilledResult<T>).value);
}
