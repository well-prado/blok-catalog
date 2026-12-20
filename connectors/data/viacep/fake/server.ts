// A fake ViaCEP (/ws/{cep}/json/) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL: bind it as the viacep connection's apiBase)
// Like ViaCEP: a known CEP answers its address, an unknown well-formed one answers 200 {"erro": "true"}, a malformed
// one answers an HTML 400. A test scripts 429, 5xx or a dropped connection.
import { startFakeHttp } from "../../../../kit/fake-http";

export const KNOWN_CEP = "01001000";
export const CITY_CEP = "78175000"; // a whole-city CEP: no street, no neighborhood

const ADDRESSES: Record<string, unknown> = {
  [KNOWN_CEP]: {
    cep: "01001-000",
    logradouro: "Praça da Sé",
    complemento: "lado ímpar",
    unidade: "",
    bairro: "Sé",
    localidade: "São Paulo",
    uf: "SP",
    estado: "São Paulo",
    regiao: "Sudeste",
    ibge: "3550308",
    gia: "1004",
    ddd: "11",
    siafi: "7107",
  },
  [CITY_CEP]: {
    cep: "78175-000",
    logradouro: "",
    complemento: "",
    unidade: "",
    bairro: "",
    localidade: "Poconé",
    uf: "MT",
    estado: "Mato Grosso",
    regiao: "Centro-Oeste",
    ibge: "5106505",
    gia: "",
    ddd: "65",
    siafi: "9129",
  },
};

const badRequest = () =>
  new Response("<html><body><h3>Http 400</h3><p>Verifique a URL</p></body></html>", {
    status: 400,
    headers: { "content-type": "text/html" },
  });

export function startFakeViaCep() {
  return startFakeHttp((req) => {
    const m = /^\/ws\/([^/]+)\/json\/$/.exec(req.path);
    if (req.method !== "GET" || !m) return badRequest();
    if (!/^\d{8}$/.test(m[1]!)) return badRequest();
    return Response.json(ADDRESSES[m[1]!] ?? { erro: "true" });
  });
}

if (import.meta.main) {
  const fake = startFakeViaCep();
  console.log(`fake ViaCEP on ${fake.url}`);
}
