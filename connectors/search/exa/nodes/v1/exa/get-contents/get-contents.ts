// exa/get-contents@1: Reads pages by address; those it could not read come apart.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  urls: string[];
  text?: boolean;
  maxCharacters?: number;
  highlights?: boolean;
  summary?: string;
  maxAgeHours?: number;
};
type Output = {
  pages: { title: string; url: string; publishedAt: string | null; author: string | null; text?: string; highlights?: string[]; summary?: string }[];
  failed: { url: string; error: string }[];
};

const pageOf = (r: any) => ({
  title: r.title ?? "", url: r.url, publishedAt: r.publishedDate ?? null, author: r.author || null,
  ...(r.text === undefined ? {} : { text: r.text }), ...(r.highlights ? { highlights: r.highlights } : {}), ...(r.summary === undefined ? {} : { summary: r.summary }),
});
const contentsOf = (x: { text?: boolean; maxCharacters?: number; highlights?: boolean; summary?: string }) => ({
  text: x.text ? (x.maxCharacters ? { maxCharacters: x.maxCharacters } : true) : undefined,
  highlights: x.highlights || undefined,
  summary: x.summary === undefined ? undefined : { query: x.summary },
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/contents", { json: { urls: input.urls, ...contentsOf({ ...input, text: input.text ?? true }), maxAgeHours: input.maxAgeHours } });
  const failed = (data.statuses ?? []).filter((x: any) => x.status === "error").map((x: any) => ({ url: x.id, error: x.error?.tag ?? "error" }));
  return { pages: (data.results ?? []).map(pageOf), failed };
}
