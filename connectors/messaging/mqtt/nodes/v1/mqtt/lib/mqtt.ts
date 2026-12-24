// Shared by the mqtt nodes (ejected with them): one connection per call, and the broker's refusals mapped to the
// catalog's common codes, never carrying the password.
import mqtt, { type MqttClient } from "mqtt";

export type Conn = { url?: string; user?: string; password?: string; clientId?: string; version?: number | string; ca?: string };
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { mqtt?: Conn } };

const CONNECT_TIMEOUT_MS = 10_000;

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

// Runs `work` on a new connection. `closed` is the error when none can be opened: nothing was asked of the broker yet.
export async function session<T>(ctx: Ctx, closed: string, work: (client: MqttClient) => Promise<T>): Promise<T> {
  const conn = ctx.connections?.mqtt;
  if (!conn?.url || !/^(mqtts?|wss?):\/\//.test(conn.url) || !URL.canParse(conn.url))
    throw new Error("the mqtt connection's url is not an mqtt://, mqtts://, ws:// or wss:// URL");
  let client: MqttClient;
  try {
    client = await mqtt.connectAsync(conn.url, {
      username: conn.user,
      password: conn.password,
      clientId: conn.clientId || `blok-${crypto.randomUUID().slice(0, 13)}`,
      protocolVersion: Number(conn.version || 4) === 5 ? 5 : 4,
      // A PEM bound from a shell often holds the two characters \n in place of a line break.
      ...(conn.ca ? { ca: conn.ca.replaceAll("\\n", "\n") } : {}),
      clean: true,
      connectTimeout: CONNECT_TIMEOUT_MS,
      reconnectPeriod: 0,
    }, false);
  } catch (e) {
    throw failure(e, closed);
  }
  let gone: ((e: Error) => void) | undefined;
  const lost = new Promise<never>((_, reject) => (gone = reject));
  lost.catch(() => {});
  client.on("error", (e) => gone!(failure(e)));
  client.on("close", () => gone!(fail("upstream_unavailable", "the MQTT broker closed the connection")));
  try {
    return await Promise.race([work(client), lost]);
  } catch (e) {
    throw failure(e);
  } finally {
    await within(client.endAsync(), 2_000).catch(() => client.end(true)); // lets a QoS 0 message leave
  }
}

export async function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(fail("upstream_unavailable", "the MQTT broker did not answer in time")), ms);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
    work.catch(() => {});
  }
}

const OURS = new Set(["invalid_input", "forbidden", "upstream_unavailable"]);

// Connect return codes of MQTT 3.1.1 (4 and 5) and reason codes of MQTT 5 (134, 135, …).
function failure(e: any, lost = "upstream_unavailable"): Error {
  if (OURS.has(e?.code)) return e;
  const said = String(e?.message ?? "");
  if ([4, 5, 134, 140].includes(e?.code)) return fail("unauthorized", said);
  if (e?.code === 135) return fail(/^Connection refused/.test(said) ? "unauthorized" : "forbidden", said);
  if ([2, 133, 144, 149, 153].includes(e?.code)) return fail("invalid_input", said);
  if (e?.code === 151) return fail("quota_exceeded", said);
  if (/certificate/i.test(said)) return new Error(`the mqtt connection's TLS failed (${said}): set its ca field`);
  if (e?.code !== undefined || /connack|connection|closed|disconnect/i.test(said)) return fail(lost, `the MQTT broker did not answer (${e?.code ?? said})`);
  return e; // a bug: an unexpected 500
}
