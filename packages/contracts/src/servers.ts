import { z } from "zod";
import { resourceId, timestamp } from "./resources";

export const serverUsageView = z.strictObject({
  serverId: resourceId,
  capturedAt: timestamp,
  intervalMs: z.int().positive(),
  cpuPercent: z.number().min(0).max(100),
  memoryPercent: z.number().min(0).max(100),
  memoryUsedMiB: z.number().nonnegative(),
  memoryTotalMiB: z.number().positive(),
  rxBytesPerSec: z.number().nonnegative(),
  txBytesPerSec: z.number().nonnegative(),
});
