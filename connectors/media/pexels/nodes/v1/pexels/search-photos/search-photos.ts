// pexels/search-photos@1: Finds photos by what they show.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  query: string;
  orientation?: "landscape" | "portrait" | "square";
  size?: "large" | "medium" | "small";
  color?: string;
  locale?: string;
  limit?: number;
  page?: number;
};
type Output = {
  photos: { id: number; url: string; alt: string; photographer: string; photographerUrl: string; width: number; height: number; originalUrl: string; largeUrl: string; mediumUrl: string; portraitUrl: string; landscapeUrl: string }[];
  total: number;
  more: boolean;
};

const photoOf = (p: any) => ({
  id: p.id, url: p.url, alt: p.alt ?? "", photographer: p.photographer ?? "", photographerUrl: p.photographer_url ?? "", width: p.width, height: p.height,
  originalUrl: p.src.original, largeUrl: p.src.large, mediumUrl: p.src.medium, portraitUrl: p.src.portrait, landscapeUrl: p.src.landscape,
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/v1/search", {
    query: { query: input.query, orientation: input.orientation, size: input.size, color: input.color, locale: input.locale, per_page: input.limit, page: input.page },
  });
  return { photos: (data.photos ?? []).map(photoOf), total: data.total_results ?? 0, more: Boolean(data.next_page) };
}
