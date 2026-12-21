// clerk/get-user@1: reads one Clerk user from the Backend API (GET /v1/users/{id}): names, e-mails and phones with
// their verification, metadata, and the banned and locked flags.
import { clerk, fail, type Ctx } from "../lib/client.ts";

const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
const verified = (x: any) => x?.verification?.status === "verified";

export default async function execute(input: { userId: string }, ctx: Ctx) {
  const c = clerk(ctx);
  const id = String(input.userId ?? "").trim();
  if (!id || /[/?#]/.test(id)) throw fail("invalid_input", "userId must be a Clerk user id (user_...)");
  const u = await c.get(`/users/${encodeURIComponent(id)}`);
  const emails = (u.email_addresses ?? []).map((e: any) => ({ id: String(e.id), email: String(e.email_address), verified: verified(e) }));
  const phones = (u.phone_numbers ?? []).map((p: any) => ({ id: String(p.id), phone: String(p.phone_number), verified: verified(p) }));
  const out: Record<string, unknown> = {
    id: String(u.id),
    emails,
    phones,
    banned: Boolean(u.banned),
    locked: Boolean(u.locked),
    publicMetadata: u.public_metadata ?? {},
    privateMetadata: u.private_metadata ?? {},
    unsafeMetadata: u.unsafe_metadata ?? {},
  };
  const opt: [string, unknown][] = [
    ["externalId", str(u.external_id)],
    ["username", str(u.username)],
    ["firstName", str(u.first_name)],
    ["lastName", str(u.last_name)],
    ["imageUrl", str(u.image_url)],
    ["primaryEmail", emails.find((e: any) => e.id === u.primary_email_address_id)?.email],
    ["primaryPhone", phones.find((p: any) => p.id === u.primary_phone_number_id)?.phone],
    ["createdAt", typeof u.created_at === "number" ? u.created_at : undefined],
    ["lastSignInAt", typeof u.last_sign_in_at === "number" ? u.last_sign_in_at : undefined],
  ];
  for (const [k, v] of opt) if (v !== undefined) out[k] = v;
  return out;
}
