// nasa/picture-of-the-day@1: Reads the astronomy picture of a day, with its explanation.
import { call, type Ctx } from "../lib/client.ts";

type Input = { date?: string };
type Output = {
  date: string;
  title: string;
  explanation: string;
  mediaType: string;
  url: string | null;
  hdUrl: string | null;
  copyright: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/planetary/apod", { query: { date: input.date } });
  return {
    date: data.date, title: data.title, explanation: data.explanation, mediaType: data.media_type, url: data.url ?? null, hdUrl: data.hdurl ?? null,
    copyright: data.copyright?.trim() ?? null,
  };
}
