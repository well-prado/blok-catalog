// beeminder/get-goal@1: Reads a goal: when it derails and what is needed before.
import { call, type Ctx } from "../lib/client.ts";

type Input = { goal: string };
type Output = {
  slug: string;
  title: string;
  safeDays: number;
  losesAt: number;
  needed: string;
  pledge: number;
  todayDone: boolean;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/goals/${encodeURIComponent(input.goal)}.json`);
  return { slug: data.slug, title: data.title ?? "", safeDays: data.safebuf, losesAt: data.losedate, needed: data.limsum ?? "", pledge: data.pledge ?? 0, todayDone: data.todayta ?? false };
}
