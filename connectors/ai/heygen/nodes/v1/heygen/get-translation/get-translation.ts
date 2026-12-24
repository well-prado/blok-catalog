// heygen/get-translation@1: Tells whether a translated video is ready, and where it is.
import { call, type Ctx } from "../lib/client.ts";

type Input = { translationId: string };
type Output = {
  translationId: string;
  state: "running" | "completed" | "failed";
  language: string | null;
  videoUrl: string | null;
  audioUrl: string | null;
  subtitleUrl: string | null;
  error: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/video-translations/${encodeURIComponent(input.translationId)}`);
  const video = data.data;
  const state = video.status === "completed" || video.status === "failed" ? video.status : "running";
  return {
    translationId: video.id, state, language: video.output_language ?? null, videoUrl: video.video_url ?? null, audioUrl: video.audio_url ?? null,
    subtitleUrl: video.srt_caption_url ?? null, error: video.failure_message ?? video.failure_code ?? null,
  };
}
