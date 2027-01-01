import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import cron from "node-cron";
import { listSubscriptions } from "../db/queries/subscriptions";
import { purgeRecordings } from "../lib/recordings/store";
import { getPromptCount } from "../lib/daily-prompt";
import { storedLocale } from "@/i18n/stored";
import { env } from "../env";
import { tick } from "./tick";

function maskSubject(subject: string): string {
  // mailto:foo@bar.com → mailto:f**@bar.com
  const match = subject.match(/^(mailto:)([^@]+)(@.+)$/i);
  if (!match) return subject.slice(0, 12) + "…";
  const [, prefix, local, domain] = match;
  return `${prefix}${local[0] ?? ""}**${domain}`;
}

// The container healthcheck checks this file's age (README, "Worker
// healthcheck"). os.tmpdir() is /tmp in the image.
const HEARTBEAT_PATH = join(tmpdir(), "journal-worker.heartbeat");

let running = false;

async function runTick() {
  if (running) return;
  running = true;
  try {
    const now = new Date();
    await tick(now);
    // Written only after a tick that finished, so a crashed or stuck worker
    // lets it go stale and the container healthcheck sees that.
    writeFileSync(HEARTBEAT_PATH, now.toISOString());
  } finally {
    running = false;
  }
}

const DB_PATH = env.DATABASE_URL.replace("file:", "");
console.log(JSON.stringify({
  evt: "worker.boot",
  dbPath: DB_PATH,
  vapidSubject: maskSubject(env.VAPID_SUBJECT),
  vapidPublicKeyPrefix: env.VAPID_PUBLIC_KEY.slice(0, 8),
  locale: storedLocale(),
  prompts: getPromptCount(storedLocale()),
  subscriptions: listSubscriptions().length,
}));

cron.schedule("* * * * *", () => {
  runTick().catch((err) => console.error(JSON.stringify({ evt: "tick.fatal", message: err instanceof Error ? err.message : String(err) })));
});

/**
 * Deletes the recordings past RECORDING_RETENTION_DAYS and their audio (see
 * purgeRecordings). A failure is logged and the worker keeps running, so the
 * reminders never depend on it; the next run tries again.
 */
function runPurge() {
  try {
    const { rows, files, failed } = purgeRecordings(new Date());
    console.log(JSON.stringify({ evt: "recordings.purge", rows, files, failed }));
  } catch (err) {
    console.error(JSON.stringify({ evt: "recordings.purge.error", message: err instanceof Error ? err.message : String(err) }));
  }
}

runPurge();
cron.schedule("0 3 * * *", runPurge, { timezone: "Europe/Budapest" });
