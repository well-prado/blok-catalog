// circleci/get-pipeline@1: A pipeline that just started has no workflow yet: it is not done.
import { call, type Ctx } from "../lib/client.ts";

type Input = { id: string };
type Output = {
  workflows: { id: string; name: string; status: string; createdAt: string; stoppedAt: string | null }[];
  done: boolean;
  succeeded: boolean;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/pipeline/${encodeURIComponent(input.id)}/workflow`);
  const workflows = data.items.map((w: any) => ({ id: w.id, name: w.name, status: w.status, createdAt: w.created_at, stoppedAt: w.stopped_at ?? null }));
  const open = ["running", "failing", "on_hold"];
  return {
    workflows, done: workflows.length > 0 && workflows.every((w: any) => !open.includes(w.status)), succeeded: workflows.length > 0 && workflows.every((w: any) => w.status === "success"),
  };
}
