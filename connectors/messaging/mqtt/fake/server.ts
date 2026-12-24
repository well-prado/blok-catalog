// MQTT is not HTTP: the tests run against a real Mosquitto 2 in Docker (kit/docker.ts) that asks for a login and lets
// the user only below home/. Run alone: bun fake/server.ts (prints the connection to bind; Ctrl-C removes it)
import mqtt from "mqtt";
import { startContainer } from "../../../../kit/docker";

export const PASSWORD = "fake-mqtt-pass";

const SETUP = [
  "cd /mosquitto/config",
  `mosquitto_passwd -b -c users blok ${PASSWORD}`,
  "printf 'user blok\\ntopic readwrite home/#\\n' > acl",
  "printf 'listener 1883\\nallow_anonymous false\\npassword_file /mosquitto/config/users\\nacl_file /mosquitto/config/acl\\n' > mosquitto.conf",
  "chown mosquitto users acl && chmod 600 users acl",
  "exec mosquitto -c /mosquitto/config/mosquitto.conf",
].join(" && ");

export async function startMosquitto() {
  const open = (port: number) => mqtt.connectAsync(`mqtt://127.0.0.1:${port}`, { username: "blok", password: PASSWORD, reconnectPeriod: 0, connectTimeout: 2000 }, false);
  const box = await startContainer({
    image: "eclipse-mosquitto:2", port: 1883, args: ["--entrypoint", "sh"], command: ["-c", SETUP],
    ready: async (port) => (await open(port)).endAsync(),
  });
  return { ...box, open: () => open(box.port), conn: { url: `mqtt://127.0.0.1:${box.port}`, user: "blok", password: PASSWORD } };
}

if (import.meta.main) {
  const server = await startMosquitto();
  console.log(`mosquitto 2 as ${server.name}:`, server.conn);
  process.on("SIGINT", () => (server.stop(), process.exit(0)));
}
