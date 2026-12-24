// nextcloud/share@1: Shares a file or a folder: a public link, a user, a group or an e-mail.
// Nextcloud takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  path: string;
  with?: "link" | "user" | "group" | "email";
  recipient?: string;
  canEdit?: boolean;
  password?: string;
  expiresOn?: string;
};
type Output = { status: "created" | "maybe_created"; id?: string; url?: string };

const KIND = { user: 0, group: 1, link: 3, email: 4 };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const kind = input.with ?? "link";
  if (kind !== "link" && !input.recipient) throw fail("invalid_input", `a share with a ${kind} needs a recipient`);
  const { data } = await call(ctx, "POST", "/ocs/v2.php/apps/files_sharing/api/v1/shares", {
    query: { format: "json" },
    form: {
      path: input.path, shareType: KIND[kind], shareWith: input.recipient, permissions: input.canEdit ? 15 : 1,
      password: input.password, expireDate: input.expiresOn,
    },
    write: true,
  });
  return { status: "created", id: String(data.ocs.data.id), url: data.ocs.data.url ?? undefined };
}
