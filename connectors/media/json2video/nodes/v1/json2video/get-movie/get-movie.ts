// json2video/get-movie@1: Tells whether a movie is ready, and where its file is.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { movieId: string };
type Output = {
  movieId: string;
  state: "running" | "succeeded" | "failed";
  url: string | null;
  thumbnailUrl: string | null;
  durationSeconds: number | null;
  error: string | null;
  data: unknown;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/movies", { query: { project: input.movieId, format: "simple" } });
  const movie = data.movie;
  if (!movie) throw fail("not_found", "no movie has this id");
  const state = movie.status === "done" ? "succeeded" : movie.status === "error" || movie.status === "timeout" ? "failed" : "running";
  return {
    movieId: movie.project, state, url: movie.url || null, thumbnailUrl: movie.thumbnail || null, durationSeconds: movie.duration ?? null,
    error: state === "failed" ? movie.message || "the render failed" : null, data: movie["client-data"] ?? null,
  };
}
