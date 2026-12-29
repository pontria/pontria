-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "emailVerified" BOOLEAN NOT NULL DEFAULT false,
    "image" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "expiresAt" DATETIME NOT NULL,
    "token" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "userId" TEXT NOT NULL,
    CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Account" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "accountId" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "accessToken" TEXT,
    "refreshToken" TEXT,
    "idToken" TEXT,
    "accessTokenExpiresAt" DATETIME,
    "refreshTokenExpiresAt" DATETIME,
    "scope" TEXT,
    "password" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Account_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Verification" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "identifier" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Workspace" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "instance" INTEGER NOT NULL DEFAULT 1,
    "name" TEXT NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'en',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "BackupStorage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "endpoint" TEXT,
    "bucket" TEXT,
    "region" TEXT NOT NULL DEFAULT 'us-east-1',
    "port" INTEGER NOT NULL DEFAULT 443,
    "accessKey" TEXT,
    "secretId" TEXT,
    "caCert" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BackupStorage_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Membership" (
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL,

    PRIMARY KEY ("workspaceId", "userId"),
    CONSTRAINT "Membership_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Membership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Secret" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "ciphertext" BLOB NOT NULL,
    "nonce" BLOB NOT NULL,
    "authTag" BLOB NOT NULL,
    "keyId" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Secret_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Server" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "generation" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "networkId" TEXT,
    "failureDomain" TEXT,
    CONSTRAINT "Server_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Server_networkId_fkey" FOREIGN KEY ("networkId") REFERENCES "Network" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Cluster" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "engine" TEXT NOT NULL,
    "generation" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "health" TEXT NOT NULL DEFAULT 'unknown',
    "desiredSpec" JSONB,
    "desiredSpecHash" TEXT,
    "observed" JSONB,
    "observedGeneration" INTEGER,
    "pkiSecretId" TEXT,
    "credentialsSecretId" TEXT,
    "pendingCredentialsSecretId" TEXT,
    "pendingCredentialsAt" DATETIME,
    "version" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Cluster_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ClusterMember" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "clusterId" TEXT NOT NULL,
    "serverId" TEXT NOT NULL,
    "stableMemberName" TEXT NOT NULL,
    "actualRole" TEXT NOT NULL DEFAULT 'unknown',
    "state" TEXT NOT NULL DEFAULT 'unknown',
    "timeline" INTEGER,
    "lagBytes" INTEGER,
    "observed" JSONB,
    "lastObservedAt" DATETIME,
    CONSTRAINT "ClusterMember_clusterId_fkey" FOREIGN KEY ("clusterId") REFERENCES "Cluster" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ClusterMember_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "Server" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ConsensusMember" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "clusterId" TEXT NOT NULL,
    "serverId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'etcd',
    "configuredName" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'unknown',
    "observed" JSONB,
    "lastObservedAt" DATETIME,
    CONSTRAINT "ConsensusMember_clusterId_fkey" FOREIGN KEY ("clusterId") REFERENCES "Cluster" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ConsensusMember_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "Server" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Operation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "planId" TEXT,
    "resourceKind" TEXT,
    "resourceId" TEXT,
    "resourceGeneration" INTEGER NOT NULL DEFAULT 1,
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "ownerLease" TEXT,
    "leaseUntil" DATETIME,
    "fencingToken" INTEGER NOT NULL DEFAULT 0,
    "actorId" TEXT,
    "cancelRequested" BOOLEAN NOT NULL DEFAULT false,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "requestHash" TEXT,
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Operation_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Operation_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Audit" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Audit_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "WorkerHeartbeat" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "seenAt" TEXT NOT NULL
);

-- CreateTable
CREATE TABLE "Network" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'existing',
    "cidr" TEXT NOT NULL,
    "allowedEndpoints" JSONB NOT NULL DEFAULT [],
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Network_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SSHConnection" (
    "serverId" TEXT NOT NULL PRIMARY KEY,
    "address" TEXT NOT NULL,
    "port" INTEGER NOT NULL,
    "username" TEXT NOT NULL,
    "route" TEXT NOT NULL,
    "bastionId" TEXT,
    "publicKey" TEXT NOT NULL,
    "secretId" TEXT NOT NULL,
    "hostKey" TEXT,
    "hostFingerprint" TEXT,
    "verifiedAt" DATETIME,
    "candidatePublicKey" TEXT,
    "candidateSecretId" TEXT,
    "candidateVerifiedAt" DATETIME,
    "disabledAt" DATETIME,
    "revokedAt" DATETIME,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "SSHConnection_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "Server" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "HostObservation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "serverId" TEXT NOT NULL,
    "checkedAt" DATETIME NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "outcome" JSONB NOT NULL,
    CONSTRAINT "HostObservation_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "Server" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PortReservation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "serverId" TEXT NOT NULL,
    "protocol" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "port" INTEGER NOT NULL,
    "instanceId" TEXT,
    "state" TEXT NOT NULL DEFAULT 'reserved',
    CONSTRAINT "PortReservation_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "Server" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SSHDiagnostic" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "serverId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'queued',
    "requestId" TEXT NOT NULL,
    "queuedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" DATETIME,
    "outcome" JSONB,
    CONSTRAINT "SSHDiagnostic_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "Server" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ServiceInstance" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "serverId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'stateless',
    "generation" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "health" TEXT NOT NULL DEFAULT 'unknown',
    "desiredSpec" JSONB NOT NULL,
    "desiredSpecHash" TEXT NOT NULL,
    "observedGeneration" INTEGER,
    "observed" JSONB,
    "configRevision" INTEGER NOT NULL DEFAULT 1,
    "instanceName" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ServiceInstance_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ServiceInstance_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "Server" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Volume" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "serverId" TEXT NOT NULL,
    "serviceInstanceId" TEXT,
    "name" TEXT NOT NULL,
    "mountPath" TEXT NOT NULL,
    "dataPath" TEXT NOT NULL,
    "lifecycle" TEXT NOT NULL DEFAULT 'retain',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Volume_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Volume_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "Server" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Volume_serviceInstanceId_fkey" FOREIGN KEY ("serviceInstanceId") REFERENCES "ServiceInstance" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ServiceVolumePurge" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "serviceInstanceId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "confirmation" TEXT NOT NULL,
    "reason" TEXT,
    "volumes" JSONB NOT NULL,
    "requestedBy" TEXT NOT NULL,
    "result" JSONB,
    "error" TEXT,
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ServiceVolumePurge_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ServiceVolumePurge_serviceInstanceId_fkey" FOREIGN KEY ("serviceInstanceId") REFERENCES "ServiceInstance" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Plan" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "resourceKind" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "baseGeneration" INTEGER NOT NULL,
    "desiredSpec" JSONB NOT NULL,
    "desiredSpecHash" TEXT NOT NULL,
    "topologyDiff" JSONB NOT NULL,
    "steps" JSONB NOT NULL,
    "risks" JSONB NOT NULL,
    "blockingChecks" JSONB NOT NULL,
    "requiredConfirmation" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "expiresAt" DATETIME NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Plan_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "OperationStep" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "operationId" TEXT NOT NULL,
    "stableKey" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "dependsOn" JSONB NOT NULL,
    "action" TEXT NOT NULL,
    "safetyClass" TEXT NOT NULL,
    "specHash" TEXT NOT NULL,
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "remoteActionId" TEXT,
    "state" TEXT NOT NULL DEFAULT 'pending',
    "lastError" JSONB,
    "compensationClass" TEXT NOT NULL DEFAULT 'reversible',
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    CONSTRAINT "OperationStep_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "Operation" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "RemoteAction" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "serverId" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "stepId" TEXT NOT NULL,
    "actionKind" TEXT NOT NULL,
    "generation" INTEGER NOT NULL,
    "fencingToken" INTEGER NOT NULL,
    "specHash" TEXT NOT NULL,
    "requestId" TEXT,
    "state" TEXT NOT NULL DEFAULT 'pending',
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    "exitStatus" TEXT,
    "evidenceRef" TEXT,
    "result" JSONB,
    "stderrRedacted" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RemoteAction_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "Operation" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ConfigArtifact" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "specHash" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "Event" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "workspaceId" TEXT NOT NULL,
    "operationId" TEXT,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Event_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Event_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "Operation" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "OperationLock" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "lockKey" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "fencingToken" INTEGER NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "AccessPoint" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "clusterId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "generation" INTEGER NOT NULL DEFAULT 1,
    "lifecycle" TEXT NOT NULL DEFAULT 'draft',
    "spec" JSONB NOT NULL,
    "upstreamId" TEXT,
    "upstreamExternalRef" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "AccessPoint_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "AccessPoint_clusterId_fkey" FOREIGN KEY ("clusterId") REFERENCES "Cluster" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "AccessPoint_upstreamId_fkey" FOREIGN KEY ("upstreamId") REFERENCES "AccessPoint" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AccessReplica" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "accessPointId" TEXT NOT NULL,
    "serverId" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "port" INTEGER NOT NULL,
    "poolPort" INTEGER,
    "healthPort" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "health" TEXT NOT NULL DEFAULT 'unknown',
    "checkedAt" DATETIME,
    "generation" INTEGER NOT NULL DEFAULT 1,
    "configRevision" INTEGER,
    "configHash" TEXT,
    "tlsSecretId" TEXT,
    CONSTRAINT "AccessReplica_accessPointId_fkey" FOREIGN KEY ("accessPointId") REFERENCES "AccessPoint" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "AccessReplica_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "Server" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Exposure" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "accessPointId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "endpoint" TEXT,
    "hostname" TEXT,
    "port" INTEGER,
    "tlsMode" TEXT,
    "config" JSONB,
    "generation" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "verifiedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Exposure_accessPointId_fkey" FOREIGN KEY ("accessPointId") REFERENCES "AccessPoint" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Database" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "clusterId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "ownerRole" TEXT NOT NULL DEFAULT 'postgres',
    "status" TEXT NOT NULL DEFAULT 'ready',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Database_clusterId_fkey" FOREIGN KEY ("clusterId") REFERENCES "Cluster" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ClusterRole" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "clusterId" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'provisioning',
    "secretId" TEXT,
    "pendingSecretId" TEXT,
    "pendingRotatedAt" DATETIME,
    "lastRotatedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ClusterRole_clusterId_fkey" FOREIGN KEY ("clusterId") REFERENCES "Cluster" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "DatabaseGrant" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "databaseId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "grants" JSONB NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DatabaseGrant_databaseId_fkey" FOREIGN KEY ("databaseId") REFERENCES "Database" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DatabaseGrant_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "ClusterRole" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "LoadBalancer" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "exposureId" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'manual',
    "modeType" TEXT NOT NULL,
    "healthPolicy" JSONB,
    "backends" JSONB,
    "externalId" TEXT,
    "providerStatus" TEXT,
    "manualConfirmedOperationId" TEXT,
    "manualConfirmedAt" DATETIME,
    "deleteProtected" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "LoadBalancer_exposureId_fkey" FOREIGN KEY ("exposureId") REFERENCES "Exposure" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "BackupPolicy" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "clusterId" TEXT,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "schedule" TEXT NOT NULL DEFAULT 'manual',
    "timeOfDay" TEXT NOT NULL DEFAULT '02:00',
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "retentionCount" INTEGER NOT NULL DEFAULT 2,
    "destination" TEXT NOT NULL DEFAULT 'local',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "lastRunAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BackupPolicy_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "BackupPolicy_clusterId_fkey" FOREIGN KEY ("clusterId") REFERENCES "Cluster" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "BackupRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "policyId" TEXT,
    "clusterId" TEXT,
    "kind" TEXT NOT NULL,
    "destination" TEXT NOT NULL DEFAULT 'local',
    "status" TEXT NOT NULL DEFAULT 'queued',
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    "artifactRef" TEXT,
    "checksum" TEXT,
    "sizeBytes" INTEGER,
    "secretId" TEXT,
    "manifest" JSONB,
    "error" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BackupRun_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "BackupRun_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "BackupPolicy" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "BackupRun_clusterId_fkey" FOREIGN KEY ("clusterId") REFERENCES "Cluster" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "RestoreRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "backupRunId" TEXT NOT NULL,
    "clusterId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "targetTime" DATETIME,
    "targetRef" TEXT,
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    "result" JSONB,
    "error" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "RestoreRun_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "RestoreRun_backupRunId_fkey" FOREIGN KEY ("backupRunId") REFERENCES "BackupRun" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "RestoreRun_clusterId_fkey" FOREIGN KEY ("clusterId") REFERENCES "Cluster" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MetricSample" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "workspaceId" TEXT NOT NULL,
    "resourceKind" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "metric" TEXT NOT NULL,
    "value" REAL NOT NULL,
    "unit" TEXT NOT NULL,
    "capturedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MetricSample_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Alert" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "dedupKey" TEXT NOT NULL,
    "resourceKind" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "rule" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "message" TEXT NOT NULL,
    "evidence" JSONB,
    "firstSeenAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledgedAt" DATETIME,
    "acknowledgedBy" TEXT,
    "snoozedUntil" DATETIME,
    "notifiedAt" DATETIME,
    "notificationKey" TEXT,
    "resolvedAt" DATETIME,
    CONSTRAINT "Alert_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AlertNotificationSettings" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "provider" TEXT NOT NULL DEFAULT 'smtp',
    "recipients" JSONB NOT NULL,
    "minSeverity" TEXT NOT NULL DEFAULT 'warning',
    "fromAddress" TEXT,
    "fromName" TEXT,
    "smtpHost" TEXT,
    "smtpPort" INTEGER NOT NULL DEFAULT 587,
    "smtpSecure" TEXT NOT NULL DEFAULT 'starttls',
    "smtpUsername" TEXT,
    "smtpPasswordSecretId" TEXT,
    "smtpTlsVerify" BOOLEAN NOT NULL DEFAULT true,
    "resendApiKeySecretId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "AlertNotificationSettings_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AlertNotification" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "alertId" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'alert',
    "provider" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "error" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AlertNotification_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "DataTask" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "clusterId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "payload" JSONB,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "result" JSONB,
    "error" TEXT,
    "createdBy" TEXT,
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "DataTask_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "DataTask_clusterId_fkey" FOREIGN KEY ("clusterId") REFERENCES "Cluster" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "RedisAcl" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "clusterId" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "policy" TEXT NOT NULL,
    "keyPattern" TEXT NOT NULL,
    "secretId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "lastRotatedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "RedisAcl_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "RedisAcl_clusterId_fkey" FOREIGN KEY ("clusterId") REFERENCES "Cluster" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "VolumePurgeRequest" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "clusterId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending_approval',
    "confirmation" TEXT NOT NULL,
    "reason" TEXT,
    "backupRunId" TEXT NOT NULL,
    "volumes" JSONB NOT NULL,
    "requestedBy" TEXT NOT NULL,
    "taskId" TEXT,
    "result" JSONB,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "VolumePurgeRequest_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "VolumePurgeRequest_clusterId_fkey" FOREIGN KEY ("clusterId") REFERENCES "Cluster" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "VolumePurgeApproval" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "requestId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "approvedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "VolumePurgeApproval_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "VolumePurgeRequest" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ClusterConfigRevision" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "clusterId" TEXT NOT NULL,
    "generation" INTEGER NOT NULL,
    "tuning" JSONB NOT NULL,
    "actorId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ClusterConfigRevision_clusterId_fkey" FOREIGN KEY ("clusterId") REFERENCES "Cluster" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Session_token_key" ON "Session"("token");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "Account_userId_idx" ON "Account"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Account_providerId_accountId_key" ON "Account"("providerId", "accountId");

-- CreateIndex
CREATE INDEX "Verification_identifier_idx" ON "Verification"("identifier");

-- CreateIndex
CREATE UNIQUE INDEX "Workspace_instance_key" ON "Workspace"("instance");

-- CreateIndex
CREATE UNIQUE INDEX "BackupStorage_workspaceId_key" ON "BackupStorage"("workspaceId");

-- CreateIndex
CREATE INDEX "Membership_userId_idx" ON "Membership"("userId");

-- CreateIndex
CREATE INDEX "Secret_workspaceId_idx" ON "Secret"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "Server_workspaceId_name_key" ON "Server"("workspaceId", "name");

-- CreateIndex
CREATE INDEX "Cluster_workspaceId_status_idx" ON "Cluster"("workspaceId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Cluster_workspaceId_name_key" ON "Cluster"("workspaceId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "ClusterMember_clusterId_stableMemberName_key" ON "ClusterMember"("clusterId", "stableMemberName");

-- CreateIndex
CREATE UNIQUE INDEX "ClusterMember_clusterId_serverId_key" ON "ClusterMember"("clusterId", "serverId");

-- CreateIndex
CREATE UNIQUE INDEX "ConsensusMember_clusterId_configuredName_key" ON "ConsensusMember"("clusterId", "configuredName");

-- CreateIndex
CREATE UNIQUE INDEX "ConsensusMember_clusterId_serverId_key" ON "ConsensusMember"("clusterId", "serverId");

-- CreateIndex
CREATE INDEX "Operation_state_leaseUntil_idx" ON "Operation"("state", "leaseUntil");

-- CreateIndex
CREATE INDEX "Operation_workspaceId_resourceKind_resourceId_state_idx" ON "Operation"("workspaceId", "resourceKind", "resourceId", "state");

-- CreateIndex
CREATE UNIQUE INDEX "Operation_workspaceId_idempotencyKey_key" ON "Operation"("workspaceId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "Audit_workspaceId_createdAt_idx" ON "Audit"("workspaceId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Network_workspaceId_cidr_key" ON "Network"("workspaceId", "cidr");

-- CreateIndex
CREATE UNIQUE INDEX "Network_workspaceId_name_key" ON "Network"("workspaceId", "name");

-- CreateIndex
CREATE INDEX "HostObservation_serverId_checkedAt_idx" ON "HostObservation"("serverId", "checkedAt");

-- CreateIndex
CREATE INDEX "PortReservation_serverId_protocol_port_idx" ON "PortReservation"("serverId", "protocol", "port");

-- CreateIndex
CREATE UNIQUE INDEX "PortReservation_serverId_protocol_address_port_key" ON "PortReservation"("serverId", "protocol", "address", "port");

-- CreateIndex
CREATE INDEX "SSHDiagnostic_state_queuedAt_idx" ON "SSHDiagnostic"("state", "queuedAt");

-- CreateIndex
CREATE INDEX "SSHDiagnostic_serverId_queuedAt_idx" ON "SSHDiagnostic"("serverId", "queuedAt");

-- CreateIndex
CREATE INDEX "ServiceInstance_workspaceId_status_idx" ON "ServiceInstance"("workspaceId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceInstance_workspaceId_name_key" ON "ServiceInstance"("workspaceId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceInstance_serverId_instanceName_key" ON "ServiceInstance"("serverId", "instanceName");

-- CreateIndex
CREATE UNIQUE INDEX "Volume_serverId_name_key" ON "Volume"("serverId", "name");

-- CreateIndex
CREATE INDEX "ServiceVolumePurge_serviceInstanceId_createdAt_idx" ON "ServiceVolumePurge"("serviceInstanceId", "createdAt");

-- CreateIndex
CREATE INDEX "ServiceVolumePurge_status_createdAt_idx" ON "ServiceVolumePurge"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Plan_workspaceId_idempotencyKey_key" ON "Plan"("workspaceId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "OperationStep_operationId_sequence_idx" ON "OperationStep"("operationId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "OperationStep_operationId_stableKey_key" ON "OperationStep"("operationId", "stableKey");

-- CreateIndex
CREATE INDEX "RemoteAction_stepId_createdAt_idx" ON "RemoteAction"("stepId", "createdAt");

-- CreateIndex
CREATE INDEX "RemoteAction_operationId_idx" ON "RemoteAction"("operationId");

-- CreateIndex
CREATE INDEX "ConfigArtifact_operationId_idx" ON "ConfigArtifact"("operationId");

-- CreateIndex
CREATE INDEX "Event_workspaceId_id_idx" ON "Event"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "Event_operationId_id_idx" ON "Event"("operationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "OperationLock_workspaceId_lockKey_key" ON "OperationLock"("workspaceId", "lockKey");

-- CreateIndex
CREATE INDEX "AccessPoint_clusterId_idx" ON "AccessPoint"("clusterId");

-- CreateIndex
CREATE INDEX "AccessPoint_upstreamId_idx" ON "AccessPoint"("upstreamId");

-- CreateIndex
CREATE UNIQUE INDEX "AccessPoint_workspaceId_name_key" ON "AccessPoint"("workspaceId", "name");

-- CreateIndex
CREATE INDEX "AccessReplica_serverId_idx" ON "AccessReplica"("serverId");

-- CreateIndex
CREATE UNIQUE INDEX "AccessReplica_accessPointId_serverId_key" ON "AccessReplica"("accessPointId", "serverId");

-- CreateIndex
CREATE INDEX "Exposure_accessPointId_status_idx" ON "Exposure"("accessPointId", "status");

-- CreateIndex
CREATE INDEX "Database_clusterId_status_idx" ON "Database"("clusterId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Database_clusterId_name_key" ON "Database"("clusterId", "name");

-- CreateIndex
CREATE INDEX "ClusterRole_clusterId_status_idx" ON "ClusterRole"("clusterId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ClusterRole_clusterId_username_key" ON "ClusterRole"("clusterId", "username");

-- CreateIndex
CREATE INDEX "DatabaseGrant_roleId_idx" ON "DatabaseGrant"("roleId");

-- CreateIndex
CREATE INDEX "DatabaseGrant_databaseId_idx" ON "DatabaseGrant"("databaseId");

-- CreateIndex
CREATE UNIQUE INDEX "DatabaseGrant_databaseId_roleId_key" ON "DatabaseGrant"("databaseId", "roleId");

-- CreateIndex
CREATE UNIQUE INDEX "LoadBalancer_exposureId_key" ON "LoadBalancer"("exposureId");

-- CreateIndex
CREATE INDEX "BackupPolicy_workspaceId_enabled_schedule_idx" ON "BackupPolicy"("workspaceId", "enabled", "schedule");

-- CreateIndex
CREATE UNIQUE INDEX "BackupPolicy_workspaceId_name_key" ON "BackupPolicy"("workspaceId", "name");

-- CreateIndex
CREATE INDEX "BackupRun_workspaceId_createdAt_idx" ON "BackupRun"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "BackupRun_status_createdAt_idx" ON "BackupRun"("status", "createdAt");

-- CreateIndex
CREATE INDEX "RestoreRun_workspaceId_createdAt_idx" ON "RestoreRun"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "MetricSample_workspaceId_capturedAt_idx" ON "MetricSample"("workspaceId", "capturedAt");

-- CreateIndex
CREATE INDEX "MetricSample_workspaceId_resourceKind_resourceId_metric_capturedAt_idx" ON "MetricSample"("workspaceId", "resourceKind", "resourceId", "metric", "capturedAt");

-- CreateIndex
CREATE INDEX "Alert_workspaceId_status_lastSeenAt_idx" ON "Alert"("workspaceId", "status", "lastSeenAt");

-- CreateIndex
CREATE UNIQUE INDEX "Alert_workspaceId_dedupKey_key" ON "Alert"("workspaceId", "dedupKey");

-- CreateIndex
CREATE UNIQUE INDEX "AlertNotificationSettings_workspaceId_key" ON "AlertNotificationSettings"("workspaceId");

-- CreateIndex
CREATE INDEX "AlertNotification_workspaceId_createdAt_idx" ON "AlertNotification"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "AlertNotification_workspaceId_alertId_idx" ON "AlertNotification"("workspaceId", "alertId");

-- CreateIndex
CREATE INDEX "DataTask_clusterId_createdAt_idx" ON "DataTask"("clusterId", "createdAt");

-- CreateIndex
CREATE INDEX "DataTask_status_createdAt_idx" ON "DataTask"("status", "createdAt");

-- CreateIndex
CREATE INDEX "RedisAcl_clusterId_status_idx" ON "RedisAcl"("clusterId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "RedisAcl_clusterId_username_key" ON "RedisAcl"("clusterId", "username");

-- CreateIndex
CREATE INDEX "VolumePurgeRequest_clusterId_createdAt_idx" ON "VolumePurgeRequest"("clusterId", "createdAt");

-- CreateIndex
CREATE INDEX "VolumePurgeRequest_status_expiresAt_idx" ON "VolumePurgeRequest"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "VolumePurgeApproval_requestId_idx" ON "VolumePurgeApproval"("requestId");

-- CreateIndex
CREATE UNIQUE INDEX "VolumePurgeApproval_requestId_userId_key" ON "VolumePurgeApproval"("requestId", "userId");

-- CreateIndex
CREATE INDEX "ClusterConfigRevision_clusterId_createdAt_idx" ON "ClusterConfigRevision"("clusterId", "createdAt");


-- Allow only one active SSH diagnostic per server.
CREATE UNIQUE INDEX "SSHDiagnostic_one_active" ON "SSHDiagnostic" ("serverId") WHERE "state" IN ('queued', 'running');
