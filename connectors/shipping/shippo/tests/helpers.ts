// The connection, a context and a shipment, shared by this connector's tests.
import { FAKE_TOKEN } from "../fake/server";

export const conn = (url: string, over: Record<string, unknown> = {}) => ({ shippo: { apiToken: FAKE_TOKEN, apiBase: url, ...over } });
let k = 0;
export const ctx = (url: string, over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: `run_1:label:${++k}`, attempt: 1, stepStarts: 1, connections: conn(url), ...over });
const addr = (name: string, zip: string) => ({ name, street1: "215 Clayton St.", city: "San Francisco", state: "CA", zip, country: "US" });
export const shipment = {
  from: addr("Shop", "94117"),
  to: addr("Ana", "10001"),
  parcels: [{ length: 20, width: 15, height: 10, distanceUnit: "cm" as const, weight: 500, massUnit: "g" as const }],
};
