// google-drive/share-file@1: Shares a file or folder with a person, a group, a company or anyone with the link.
import { fail, type DriveCtx as Ctx, fileCall } from "../lib/drive.ts";

type Input = {
  fileId: string;
  role: "reader" | "commenter" | "writer";
  with: "user" | "group" | "domain" | "anyone";
  email?: string;
  domain?: string;
  notify?: boolean;
  message?: string;
};
type Output = { permissionId: string; url: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const needs = { user: input.email, group: input.email, domain: input.domain, anyone: "-" }[input.with];
  if (!needs) throw fail("invalid_input", `sharing with a ${input.with} needs ${input.with === "domain" ? "domain" : "email"}`);
  const path = `/${encodeURIComponent(input.fileId)}`;
  const personal = input.with === "user" || input.with === "group";
  const query = { fields: "id", ...(personal ? { sendNotificationEmail: String(input.notify ?? false) } : {}), ...(personal && input.notify && input.message ? { emailMessage: input.message } : {}) };
  const body = { type: input.with, role: input.role, emailAddress: personal ? input.email : undefined, domain: input.with === "domain" ? input.domain : undefined };
  const { id } = await fileCall(ctx, "POST", `${path}/permissions`, query, body);
  return { permissionId: id, url: (await fileCall(ctx, "GET", path, { fields: "webViewLink" })).webViewLink ?? "" };
}
