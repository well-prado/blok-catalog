// youtube/update-video@1: YouTube's update blanks every field it is not given, so the node reads the video first
// and sends all of them.
import { call, fail, type Ctx, signedIn } from "../lib/client.ts";

type Input = {
  videoId: string;
  title?: string;
  description?: string;
  tags?: string[];
  privacy?: "private" | "unlisted" | "public";
};
type Output = { videoId: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  signedIn(ctx, true);
  const { data } = await call(ctx, "GET", "/youtube/v3/videos", { query: { part: "snippet,status", id: input.videoId } });
  const old = data.items?.[0];
  if (!old) throw fail("not_found", `there is no video ${input.videoId}`);
  const { title, description, tags, categoryId, defaultLanguage } = old.snippet;
  const { privacyStatus, embeddable, license, publicStatsViewable, selfDeclaredMadeForKids } = old.status;
  await call(ctx, "PUT", "/youtube/v3/videos", {
    query: { part: "snippet,status" },
    json: {
      id: input.videoId,
      snippet: { title: input.title ?? title, description: input.description ?? description, tags: input.tags ?? tags, categoryId, defaultLanguage },
      status: { privacyStatus: input.privacy ?? privacyStatus, embeddable, license, publicStatsViewable, selfDeclaredMadeForKids },
    },
  });
  return { videoId: input.videoId };
}
