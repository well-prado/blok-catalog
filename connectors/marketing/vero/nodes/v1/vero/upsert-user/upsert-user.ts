// vero/upsert-user@1: Creates a user, or changes the properties given. Safe to repeat.
import { call, type Ctx } from "../lib/client.ts";

type Input = { userId: string; email?: string; properties?: Record<string, unknown>; onlyExisting?: boolean };
type Output = { status: "saved" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "POST", "/users/track", {
    json: { id: input.userId, email: input.email, data: input.properties, extras: input.onlyExisting ? { update_only: "true" } : undefined },
  });
  return { status: "saved" };
}
