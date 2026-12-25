// grafana-oncall/send-alert@1: Opens an alert, adds to the open one with the same alertUid, or resolves it (state ok).
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  title: string;
  message?: string;
  state?: "alerting" | "ok";
  alertUid?: string;
  imageUrl?: string;
  link?: string;
};
type Output = {
  alertUid: string;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (input.state === "ok" && !input.alertUid) throw fail("invalid_input", "state ok needs the alertUid of the alert to resolve");
  const alertUid = input.alertUid ?? ctx.stepKey ?? crypto.randomUUID();
  await call(ctx, "POST", "", {
    json: { alert_uid: alertUid, title: input.title, message: input.message, state: input.state ?? "alerting", image_url: input.imageUrl, link_to_upstream_details: input.link },
  });
  return { alertUid };
}
