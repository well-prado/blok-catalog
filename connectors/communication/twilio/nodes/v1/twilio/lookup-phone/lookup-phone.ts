// twilio/lookup-phone@1: Says whether a phone number is valid and its country, and, for a fee, its line type.
import { call, type Ctx } from "../lib/client.ts";

type Input = { phone: string; country?: string; lineType?: boolean };
type Output = {
  valid: boolean;
  phone: string | null;
  national: string | null;
  country: string | null;
  lineType: string | null;
  carrier: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/v2/PhoneNumbers/${encodeURIComponent(input.phone)}`, { query: { CountryCode: input.country, Fields: input.lineType ? "line_type_intelligence" : undefined } });
  const line = data.line_type_intelligence;
  return {
    valid: Boolean(data.valid), phone: data.phone_number ?? null, national: data.national_format ?? null, country: data.country_code ?? null, lineType: line?.type ?? null,
    carrier: line?.carrier_name ?? null,
  };
}
