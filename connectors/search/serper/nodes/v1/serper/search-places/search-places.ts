// serper/search-places@1: Finds businesses on Google Maps, with address, phone and rating.
import { call, type Ctx } from "../lib/client.ts";

type Input = { query: string; country?: string; language?: string; location?: string; page?: number };
type Output = {
  places: { name: string; address: string; phone: string | null; website: string | null; category: string | null; rating: number | null; ratings: number | null; latitude: number | null; longitude: number | null; placeKey: string | null }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/places", { json: { q: input.query, gl: input.country, hl: input.language, location: input.location, page: input.page } });
  const places = (data.places ?? []).map((p: any) => ({
    name: p.title, address: p.address ?? "", phone: p.phoneNumber ?? null, website: p.website ?? null, category: p.category ?? null,
    rating: p.rating ?? null, ratings: p.ratingCount ?? null, latitude: p.latitude ?? null, longitude: p.longitude ?? null, placeKey: p.cid ?? null,
  }));
  return { places };
}
