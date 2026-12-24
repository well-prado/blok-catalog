// json2video/create-movie@1: Starts a video from its scenes, or from a template and its variables; get-movie
// answers the file.
// JSON2Video takes no idempotency key, so a step that has started before does nothing and answers maybe_started.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  movie?: Record<string, unknown>;
  templateId?: string;
  variables?: Record<string, unknown>;
  webhookUrl?: string;
  data?: Record<string, unknown>;
};
type Output = { status: "started" | "maybe_started"; movieId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_started" };
  if (!input.movie === !input.templateId) throw fail("invalid_input", "give movie or templateId, one of them");
  const hooks = input.webhookUrl ? [{ destinations: [{ type: "webhook", endpoint: input.webhookUrl }] }] : [];
  const own = Array.isArray(input.movie?.exports) ? input.movie.exports : [];
  const { data } = await call(ctx, "POST", "/movies", {
    json: {
      ...input.movie, template: input.templateId, variables: input.variables ?? input.movie?.variables, "client-data": input.data ?? input.movie?.["client-data"],
      ...(hooks.length || own.length ? { exports: [...own, ...hooks] } : {}),
    },
    write: true,
  });
  return { status: "started", movieId: data.project };
}
