// highlevel/upsert-opportunity@1: Creates an opportunity for a contact in a pipeline, or updates the one the
// contact already has there.
import { call, connection, type Ctx } from "../lib/client.ts";

type Input = {
  pipelineId: string;
  contactId: string;
  name?: string;
  stageId?: string;
  status?: "open" | "won" | "lost" | "abandoned";
  value?: number;
};
type Output = { id: string; created: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/opportunities/upsert", {
    json: {
      locationId: connection(ctx).locationId, pipelineId: input.pipelineId, contactId: input.contactId, name: input.name,
      pipelineStageId: input.stageId, status: input.status, monetaryValue: input.value,
    },
  });
  return { id: data.opportunity.id, created: data.new === true };
}
