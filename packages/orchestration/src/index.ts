import type { operation } from "@ha-manager/contracts";
import type { SSHRequest, SSHResult } from "@ha-manager/ssh-executor";
import type { z } from "zod";

export * from "./plan";

export interface OperationLease {
  operationId: string;
  ownerId: string;
  expiresAt: string;
  fencingToken: number;
}

export interface OperationStore {
  acquire(
    operationId: string,
    ownerId: string,
    leaseUntil: string,
  ): Promise<OperationLease | null>;
  find(
    workspaceId: string,
    operationId: string,
  ): Promise<z.infer<typeof operation> | null>;
  recordIntent(lease: OperationLease, request: SSHRequest): Promise<void>;
  recordResult(
    lease: OperationLease,
    requestId: string,
    result: SSHResult,
  ): Promise<void>;
}
