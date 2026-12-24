// heygen/list-voices@1: Lists HeyGen's voices, or your clones, by language and style.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  type?: "public" | "private";
  language?: string;
  locale?: string;
  gender?: "male" | "female";
  query?: string;
  limit?: number;
  cursor?: string;
};
type Output = {
  voices: { voiceId: string; name: string; language: string | null; locale: string | null; gender: string | null; previewUrl: string | null }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/models/audio/voices", {
    query: { type: input.type ?? "public", language: input.language, locale: input.locale, gender: input.gender, query: input.query, limit: input.limit, token: input.cursor },
  });
  const voices = (data.data ?? []).map((x: any) => ({
    voiceId: x.voice_id, name: x.name ?? "", language: x.language ?? null, locale: x.locale ?? null, gender: x.gender ?? null, previewUrl: x.preview_audio_url ?? null,
  }));
  return { voices, cursor: data.has_more ? data.next_token ?? null : null };
}
