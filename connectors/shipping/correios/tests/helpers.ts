// The connection and a context, shared by this connector's tests.
import { FAKE_CARD, FAKE_CODE, FAKE_USER } from "../fake/server";

export const conn = (url: string, over: Record<string, unknown> = {}) => ({
  correios: { user: FAKE_USER, accessCode: FAKE_CODE, postingCard: FAKE_CARD, apiBase: url, ...over },
});
export const ctx = (url: string, over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:s", attempt: 1, stepStarts: 1, connections: conn(url), ...over });
