// clockify/create-project@1: Creates a project.
// Clockify takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, workspace } from "../lib/client.ts";

type Input = { name: string; clientId?: string; color?: string; billable?: boolean; public?: boolean };
type Output = { status: "created" | "maybe_created"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", `${workspace(ctx)}/projects`, {
    json: { name: input.name, clientId: input.clientId, color: input.color, billable: input.billable, isPublic: input.public },
    write: true,
  });
  return { status: "created", id: data.id };
}
