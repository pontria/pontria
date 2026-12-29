import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { database } from "@ha-manager/db";
import { observeAccess } from "./access-exec";
import { processAlertNotifications } from "./alert-email";
import { processNextBackup, scheduleBackupPolicies } from "./backup-exec";
import { observeClusters } from "./cluster-exec";
import { processNextDataTask } from "./data-admin";
import {
  resetInterruptedDiagnostics,
  runNextDiagnostic,
  scheduleDiagnostics,
} from "./diagnostics";
import { observeOperations } from "./operations-monitor";
import { runNextOperation } from "./orchestrator";
import { observeRedisClusters } from "./redis-exec";
import { processNextServiceVolumePurge } from "./volume-purge";

const db = await database();
const workerId = `${process.pid}-${randomUUID()}`;
let stopping = false;
let tick: ReturnType<typeof setTimeout> | undefined;

function stop() {
  stopping = true;
  if (tick) clearTimeout(tick);
}
process.once("SIGTERM", stop);
process.once("SIGINT", stop);

async function pulse() {
  const seenAt = new Date().toISOString();
  await db.workerHeartbeat.upsert({
    where: { id: 1 },
    create: { id: 1, seenAt },
    update: { seenAt },
  });
}

async function heartbeat() {
  if (stopping) return;
  try {
    await pulse();
  } catch {
    console.error("Worker heartbeat unavailable.");
  }
  if (!stopping) tick = setTimeout(heartbeat, 5000);
}

async function operationLoop() {
  while (!stopping) {
    let worked = false;
    try {
      worked = await runNextOperation(db, workerId);
    } catch (error) {
      console.error(
        "Worker operation loop recovered from an error.",
        error instanceof Error ? error.name : "unknown",
        error instanceof Error && "code" in error ? String(error.code) : "",
      );
    }
    if (!worked) await delay(300);
  }
}

async function clusterLoop() {
  while (!stopping) {
    try {
      await observeClusters(db);
      await observeRedisClusters(db);
      await observeAccess(db);
    } catch {
      console.error("Worker cluster observation recovered from an error.");
    }
    await delay(4000);
  }
}

async function backupLoop() {
  let scheduleAt = 0;
  while (!stopping) {
    let worked = false;
    try {
      if (Date.now() >= scheduleAt) {
        await scheduleBackupPolicies(db);
        scheduleAt = Date.now() + 15_000;
      }
      worked = await processNextBackup(db);
    } catch (error) {
      console.error(
        "Worker backup loop recovered from an error.",
        error instanceof Error ? error.name : "unknown",
      );
    }
    if (!worked) await delay(1000);
  }
}

async function dataAdminLoop() {
  while (!stopping) {
    let worked = false;
    try {
      worked = await processNextDataTask(db);
      if (!worked) worked = await processNextServiceVolumePurge(db);
    } catch (error) {
      console.error(
        "Worker data admin loop recovered from an error.",
        error instanceof Error ? error.name : "unknown",
      );
    }
    if (!worked) await delay(1000);
  }
}

async function monitorLoop() {
  let last = 0;
  while (!stopping) {
    try {
      if (Date.now() - last >= 15_000) {
        await observeOperations(db);
        last = Date.now();
      }
    } catch {
      console.error("Worker monitoring recovered from an error.");
    }
    await delay(2000);
  }
}

async function alertEmailLoop() {
  while (!stopping) {
    try {
      await processAlertNotifications(db);
    } catch (error) {
      console.error(
        "Worker alert email loop recovered from an error.",
        error instanceof Error ? error.name : "unknown",
      );
    }
    await delay(15_000);
  }
}

async function diagnosticLoop() {
  let scheduleAt = 0;
  while (!stopping) {
    try {
      if (Date.now() >= scheduleAt) {
        await scheduleDiagnostics(db);
        scheduleAt = Date.now() + 20_000;
      }
      if (!(await runNextDiagnostic(db))) await delay(500);
    } catch (error) {
      console.error(
        "Worker diagnostic loop recovered from an error.",
        error instanceof Error ? error.name : "unknown",
        error instanceof Error && "code" in error ? String(error.code) : "",
      );
      await delay(1000);
    }
  }
}

try {
  await resetInterruptedDiagnostics(db);
  await observeClusters(db).catch(() => undefined);
  await observeRedisClusters(db).catch(() => undefined);
  await heartbeat();
  await Promise.all([
    operationLoop(),
    backupLoop(),
    dataAdminLoop(),
    monitorLoop(),
    alertEmailLoop(),
    diagnosticLoop(),
    clusterLoop(),
  ]);
} catch {
  console.error("Worker loop stopped.");
  process.exitCode = 1;
} finally {
  stop();
  await db.$disconnect();
}
