// heygen/get-video@1: Tells whether a video is ready, and where its files are.
import { call, type Ctx } from "../lib/client.ts";

type Input = { videoId: string };
type Output = {
  videoId: string;
  state: "running" | "completed" | "failed";
  videoUrl: string | null;
  thumbnailUrl: string | null;
  subtitleUrl: string | null;
  durationSeconds: number | null;
  error: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/videos/${encodeURIComponent(input.videoId)}`);
  const video = data.data;
  const state = video.status === "completed" || video.status === "failed" ? video.status : "running";
  return {
    videoId: video.id, state, videoUrl: video.video_url ?? null, thumbnailUrl: video.thumbnail_url ?? null, subtitleUrl: video.subtitle_url ?? null,
    durationSeconds: video.duration ?? null, error: video.failure_message ?? video.failure_code ?? null,
  };
}
