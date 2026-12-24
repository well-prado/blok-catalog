// google-business/list-reviews@1: Lists a location's reviews, the last updated first.
import { call, type Ctx, placePath } from "../lib/client.ts";

type Input = { account: string; location: string; limit?: number; cursor?: string };
type Output = {
  reviews: { id: string; stars: number; comment: string; author: string; createdAt: string; updatedAt: string; reply: string | null }[];
  average: number | null;
  total: number;
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `${placePath(input.account, input.location)}/reviews`, { query: { pageSize: input.limit ?? 50, pageToken: input.cursor } });
  const STARS = ["", "ONE", "TWO", "THREE", "FOUR", "FIVE"];
  return {
    reviews: (data.reviews ?? []).map((x: any) => ({
      id: x.reviewId, stars: Math.max(0, STARS.indexOf(x.starRating)), comment: x.comment ?? "", author: x.reviewer?.displayName ?? "", createdAt: x.createTime, updatedAt: x.updateTime,
      reply: x.reviewReply?.comment ?? null,
    })),
    average: data.averageRating ?? null, total: data.totalReviewCount ?? 0, cursor: data.nextPageToken ?? null,
  };
}
