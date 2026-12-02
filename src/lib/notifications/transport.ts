import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { NotificationChannel } from "@prisma/client";

/**
 * Delivery adapters for patient notifications.
 *
 * This version ships only MOCK transports: nothing leaves the machine and no internet access or
 * provider credentials are needed. Each "delivered" message is appended as a JSON line to
 * `<MOCK_OUTBOX_DIR>/<channel>.jsonl` so it can be inspected. A real provider (SMTP, an SMS API)
 * plugs in by implementing `NotificationTransport` and registering it in `createTransports`.
 */

export interface OutboundMessage {
  notificationId: string;
  channel: NotificationChannel;
  to: string;
  subject: string | null;
  body: string;
}

export interface NotificationTransport {
  readonly name: string;
  send(message: OutboundMessage): Promise<{ providerMessageId: string }>;
}

export type TransportMap = Record<NotificationChannel, NotificationTransport>;

/** Writes messages to a local JSONL file. `failureRate` (0–1) injects failures to exercise retries. */
export class MockFileTransport implements NotificationTransport {
  readonly name: string;

  constructor(
    private readonly channel: NotificationChannel,
    private readonly directory: string,
    private readonly failureRate = 0,
  ) {
    this.name = `mock-${channel.toLowerCase()}`;
  }

  async send(message: OutboundMessage) {
    if (this.failureRate > 0 && Math.random() < this.failureRate) {
      throw new Error(`Simulated ${this.channel} provider failure`);
    }
    const providerMessageId = `mock-${randomUUID()}`;
    await mkdir(this.directory, { recursive: true });
    const line = JSON.stringify({ providerMessageId, deliveredAt: new Date().toISOString(), ...message });
    await appendFile(path.join(this.directory, `${this.channel.toLowerCase()}.jsonl`), `${line}\n`, "utf8");
    return { providerMessageId };
  }
}

/** Keeps messages in memory (used by tests). */
export class InMemoryTransport implements NotificationTransport {
  readonly name = "in-memory";
  readonly sent: OutboundMessage[] = [];
  failNext = 0;

  async send(message: OutboundMessage) {
    if (this.failNext > 0) {
      this.failNext--;
      throw new Error("Simulated provider failure");
    }
    this.sent.push(message);
    return { providerMessageId: `mem-${this.sent.length}` };
  }
}

export function createTransports(env: NodeJS.ProcessEnv = process.env): TransportMap {
  const kind = env.NOTIFICATION_TRANSPORT ?? "mock";
  if (kind !== "mock") {
    throw new Error(`Unsupported NOTIFICATION_TRANSPORT "${kind}". Only "mock" is available in this version.`);
  }
  const directory = path.resolve(env.MOCK_OUTBOX_DIR ?? ".data/mock-outbox");
  const failureRate = Number(env.MOCK_FAILURE_RATE ?? 0) || 0;
  return {
    EMAIL: new MockFileTransport("EMAIL", directory, failureRate),
    SMS: new MockFileTransport("SMS", directory, failureRate),
  };
}
