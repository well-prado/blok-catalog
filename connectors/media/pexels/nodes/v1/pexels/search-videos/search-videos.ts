// pexels/search-videos@1: Finds videos by what they show, each with its files by size.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  query: string;
  orientation?: "landscape" | "portrait" | "square";
  size?: "large" | "medium" | "small";
  locale?: string;
  limit?: number;
  page?: number;
};
type Output = {
  videos: { id: number; url: string; author: string; authorUrl: string; durationSeconds: number; width: number; height: number; imageUrl: string; files: { url: string; quality: string | null; type: string; width: number | null; height: number | null }[] }[];
  total: number;
  more: boolean;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/videos/search", {
    query: { query: input.query, orientation: input.orientation, size: input.size, locale: input.locale, per_page: input.limit, page: input.page },
  });
  const videos = (data.videos ?? []).map((v: any) => ({
    id: v.id, url: v.url, author: v.user?.name ?? "", authorUrl: v.user?.url ?? "", durationSeconds: v.duration, width: v.width, height: v.height, imageUrl: v.image ?? "",
    files: (v.video_files ?? [])
      .map((f: any) => ({ url: f.link, quality: f.quality ?? null, type: f.file_type ?? "", width: f.width ?? null, height: f.height ?? null }))
      .sort((x: any, y: any) => (y.width ?? 0) - (x.width ?? 0)),
  }));
  return { videos, total: data.total_results ?? 0, more: Boolean(data.next_page) };
}
