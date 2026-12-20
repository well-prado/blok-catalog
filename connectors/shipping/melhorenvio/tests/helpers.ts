// The fake, the connection and a context, shared by this connector's tests.
import { FAKE_TOKEN } from "../fake/server";

export const UA = "Loja Teste (dev@example.com)";
export const conn = (url: string, over: Record<string, unknown> = {}) => ({ melhorenvio: { token: FAKE_TOKEN, userAgent: UA, apiBase: url, ...over } });
let k = 0;
export const ctxFor = (url: string) => (over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: `run_1:ship:${++k}`,
  attempt: 1,
  stepStarts: 1,
  connections: conn(url),
  ...over,
});
export const box = { weightGrams: 300, heightCm: 4, widthCm: 12, lengthCm: 17 };
export const party = (postalCode: string, name: string) => ({
  name,
  phone: "11999990000",
  email: "a@example.com",
  document: "123.456.789-09",
  address: "Rua A",
  number: "10",
  district: "Centro",
  city: "São Paulo",
  stateAbbr: "SP",
  postalCode,
});
