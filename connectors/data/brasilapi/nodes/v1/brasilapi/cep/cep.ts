// brasilapi/cep@1: a Brazilian postal code (CEP) on BrasilAPI, GET /api/cep/v2/{cep}, with coordinates when it has them.
import { type Ctx, cleanCep, get, text } from "../lib/client";

type Input = { cep: string };
type Output = {
  cep: string;
  state: string;
  city: string;
  neighborhood: string | null;
  street: string | null;
  service: string | null;
  location: { latitude: number; longitude: number } | null;
};

// BrasilAPI sends coordinates as strings ("-46.6339") inside location.coordinates, or an empty object.
function location(body: any): Output["location"] {
  const c = body?.location?.coordinates ?? {};
  const latitude = Number.parseFloat(c.latitude);
  const longitude = Number.parseFloat(c.longitude);
  return Number.isFinite(latitude) && Number.isFinite(longitude) ? { latitude, longitude } : null;
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const cep = cleanCep(input.cep);
  const body = await get(ctx, `/api/cep/v2/${cep}`);
  return {
    cep: String(body.cep ?? cep).replace(/\D/g, "") || cep,
    state: String(body.state ?? ""),
    city: String(body.city ?? ""),
    neighborhood: text(body.neighborhood),
    street: text(body.street),
    service: text(body.service),
    location: location(body),
  };
}
