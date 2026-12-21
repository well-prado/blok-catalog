// auth0/update-user-metadata@1: merges user_metadata and/or app_metadata into an Auth0 user (PATCH /api/v2/users/{id}).
// Auth0 merges the top-level keys (a nested object is replaced whole) and removes a key set to null, so the same patch
// sent twice leaves the same user: a replayed step changes nothing more.
import { auth0, fail, userPath, type Ctx } from "../lib/client.ts";

type Input = { userId: string; userMetadata?: Record<string, unknown>; appMetadata?: Record<string, unknown> };

const isObject = (v: unknown) => v !== null && typeof v === "object" && !Array.isArray(v);

export default async function execute(input: Input, ctx: Ctx) {
  const call = auth0(ctx);
  const path = userPath(input.userId);
  const patch: Record<string, unknown> = {};
  if (input.userMetadata !== undefined) patch.user_metadata = input.userMetadata;
  if (input.appMetadata !== undefined) patch.app_metadata = input.appMetadata;
  if (!Object.keys(patch).length) throw fail("invalid_input", "give userMetadata, appMetadata or both");
  for (const v of Object.values(patch)) if (!isObject(v)) throw fail("invalid_input", "userMetadata and appMetadata must be objects");
  const u = await call("PATCH", path, patch);
  return { userId: String(u.user_id), userMetadata: u.user_metadata ?? {}, appMetadata: u.app_metadata ?? {} };
}
