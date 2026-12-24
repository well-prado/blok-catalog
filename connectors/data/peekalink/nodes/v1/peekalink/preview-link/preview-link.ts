// peekalink/preview-link@1: Reads what a link shows.
import { call, type Ctx } from "../lib/client.ts";

type Input = { url: string; language?: string };
type Output = {
  url: string;
  domain: string;
  type: string;
  title: string | null;
  description: string | null;
  imageUrl: string | null;
  language: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/", { json: { link: input.url }, headers: input.language ? { "accept-language": input.language } : {} });
  const picture = (x: any) => x?.original?.url ?? x?.large?.url ?? x?.medium?.url ?? x?.thumbnail?.url ?? null;
  return {
    url: data.redirectionUrl || data.url, domain: data.domain, type: data.type ?? "LINK", title: data.title ?? null, description: data.description ?? null, imageUrl: picture(data.image),
    language: data.language ?? null,
  };
}
