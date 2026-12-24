// Kafka speaks its own protocol: the tests run against a real apache/kafka:4.1.0 broker in Docker (kit/docker.ts) that
// asks for a SASL login. Run alone: bun fake/server.ts (prints the connection to bind; Ctrl-C removes it)
import { Admin } from "@platformatic/kafka";
import { freePort, startContainer } from "../../../../kit/docker";

export const PASSWORD = "fake-kafka-pass";

export async function startKafka() {
  // A broker tells its clients its own address, so the outside port is chosen before it starts.
  const port = freePort();
  const options = { clientId: "admin", bootstrapBrokers: [`127.0.0.1:${port}`], retries: 0, sasl: { mechanism: "PLAIN" as const, username: "blok", password: PASSWORD } };
  const box = await startContainer({
    image: "apache/kafka:4.1.0", port, hostPort: port,
    env: {
      KAFKA_NODE_ID: "1", KAFKA_PROCESS_ROLES: "broker,controller", KAFKA_CONTROLLER_QUORUM_VOTERS: "1@localhost:29093",
      KAFKA_LISTENERS: `CLIENT://:${port},INTERNAL://localhost:29092,CONTROLLER://localhost:29093`,
      KAFKA_ADVERTISED_LISTENERS: `CLIENT://127.0.0.1:${port},INTERNAL://localhost:29092`,
      KAFKA_LISTENER_SECURITY_PROTOCOL_MAP: "CLIENT:SASL_PLAINTEXT,INTERNAL:PLAINTEXT,CONTROLLER:PLAINTEXT",
      KAFKA_CONTROLLER_LISTENER_NAMES: "CONTROLLER", KAFKA_INTER_BROKER_LISTENER_NAME: "INTERNAL", KAFKA_SASL_ENABLED_MECHANISMS: "PLAIN",
      KAFKA_LISTENER_NAME_CLIENT_PLAIN_SASL_JAAS_CONFIG: `org.apache.kafka.common.security.plain.PlainLoginModule required user_blok="${PASSWORD}";`,
      KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR: "1", KAFKA_TRANSACTION_STATE_LOG_REPLICATION_FACTOR: "1", KAFKA_TRANSACTION_STATE_LOG_MIN_ISR: "1",
    },
    ready: async () => {
      const a = new Admin(options);
      await a.listTopics().finally(() => a.close());
    },
  });
  return { ...box, options, admin: new Admin(options), conn: { brokers: `127.0.0.1:${port}`, tls: "off", user: "blok", password: PASSWORD } };
}

if (import.meta.main) {
  const server = await startKafka();
  console.log(`apache/kafka:4.1.0 as ${server.name}:`, server.conn);
  process.on("SIGINT", () => (server.stop(), process.exit(0)));
}
