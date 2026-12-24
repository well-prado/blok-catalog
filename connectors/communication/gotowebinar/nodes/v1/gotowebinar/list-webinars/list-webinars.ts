// gotowebinar/list-webinars@1: Lists the organizer's webinars between two dates.
import { call, type Ctx, exact, path, webinarOf } from "../lib/client.ts";

type Input = { from: string; to: string; page?: number; limit?: number };
type Output = {
  webinars: { webinarKey: string; subject: string; description: string; startsAt: string | null; endsAt: string | null; timezone: string; registrationUrl: string }[];
  total: number;
  pages: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { bytes } = await call(ctx, "GET", path(ctx), { query: { fromTime: input.from, toTime: input.to, page: input.page ?? 0, size: input.limit ?? 100 } });
  const data = exact(bytes);
  return { webinars: (data._embedded?.webinars ?? []).map(webinarOf), total: data.page?.totalElements ?? 0, pages: data.page?.totalPages ?? 0 };
}
