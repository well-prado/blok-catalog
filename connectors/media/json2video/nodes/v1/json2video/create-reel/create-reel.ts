// json2video/create-reel@1: Makes a whole narrated reel of up to 90 seconds from an idea or a script; get-reel
// answers the file.
import { call, fail, type Ctx } from "../lib/client.ts";
import { createHash } from "node:crypto";

type Input = {
  idea?: string;
  script?: string;
  type?: "photo" | "motion";
  format?: "vertical" | "horizontal" | "square";
  lengthSeconds?: number;
  language?: string;
  voice?: string;
  photos?: string[];
  webhookUrl?: string;
  data?: Record<string, unknown>;
};
type Output = { reelId: string; state: "running" | "waiting" | "succeeded" | "failed" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!input.idea === !input.script) throw fail("invalid_input", "give idea or script, one of them");
  // JSON2Video keeps this id for 24 hours: the step's second try gets the same reel, charged once.
  const key = ctx.stepKey ? createHash("sha256").update(ctx.stepKey).digest("hex") : undefined;
  const { data } = await call(ctx, "POST", "/reels", {
    json: {
      type: input.type ?? "photo", idea: input.idea, script: input.script, format: input.format, length: input.lengthSeconds, language: input.language,
      voice: input.voice, photos: input.photos, webhook: input.webhookUrl, client_data: input.data, client_request_id: key,
    },
  });
  const states = { done: "succeeded", error: "failed", waiting: "waiting" } as const;
  return { reelId: data.reel.id, state: states[data.reel.status as keyof typeof states] ?? "running" };
}
