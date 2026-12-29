import type { observation, resource } from "@ha-manager/contracts";
import type { z } from "zod";

export interface InventoryReader {
  findResource(
    workspaceId: string,
    resourceId: string,
  ): Promise<z.infer<typeof resource> | null>;
  findLatestObservation(
    workspaceId: string,
    resourceId: string,
  ): Promise<z.infer<typeof observation> | null>;
}

export * from "./alert-notifications";
export * from "./backup-storage";
export { database, PrismaClient } from "./database";
export { Prisma } from "./generated/client";
export * from "./vault";
