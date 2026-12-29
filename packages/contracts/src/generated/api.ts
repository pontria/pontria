export interface paths {
    "/api/v1/access-points": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listAccessPoints"];
        put?: never;
        post: operations["createAccessPoint"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/access-points/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getAccessPoint"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/access-points/{id}/ca": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getAccessPointCa"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/access-points/chains": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["createAccessChain"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/exposures": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listExposures"];
        put?: never;
        post: operations["createExposure"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/exposures/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getExposure"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["updateExposure"];
        trace?: never;
    };
    "/api/v1/exposures/{id}/export-guide": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["exportExposureGuide"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/exposures/{id}/verify": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["verifyExposure"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/profile": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getProfile"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["updateProfile"];
        trace?: never;
    };
    "/api/v1/profile/password": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["updateProfilePassword"];
        trace?: never;
    };
    "/api/v1/plans": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["createPlan"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/plans/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getPlan"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/plans/{id}/apply": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["applyPlan"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/operations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listOperations"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/operations/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getOperation"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/operations/{id}/events": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["streamOperationEvents"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/operations/{id}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["cancelOperation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/operations/{id}/resume": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["resumeOperation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/networks": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listNetworks"];
        put?: never;
        post: operations["createNetwork"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/networks/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["updateNetwork"];
        trace?: never;
    };
    "/api/v1/clusters": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listClusters"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/clusters/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getCluster"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/clusters/{id}/topology": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getClusterTopology"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/backup-storage": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getBackupStorage"];
        put: operations["updateBackupStorage"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/deployments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listDeployments"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/deployments/templates": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listDeploymentTemplates"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/deployments/templates/{templateId}/plan": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["planTemplateDeployment"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/deployments/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getDeployment"];
        put?: never;
        post?: never;
        delete: operations["deleteDeployment"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/deployments/{id}/preflight": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["deploymentPreflight"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/deployments/{id}/volume-purges": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listDeploymentVolumePurges"];
        put?: never;
        post: operations["createDeploymentVolumePurge"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        ApiError: {
            /** @enum {string} */
            code: "E_INVALID_REQUEST" | "E_UNAUTHORIZED" | "E_FORBIDDEN" | "E_NOT_FOUND" | "E_CONFLICT" | "E_RATE_LIMIT" | "E_UNAVAILABLE" | "E_PREFLIGHT_INVALID" | "E_SSH_UNREACHABLE" | "E_SSH_HOST_KEY_UNKNOWN" | "E_SSH_HOST_KEY_CHANGED" | "E_SSH_AUTH" | "E_SSH_PERMISSION" | "E_REMOTE_UNKNOWN" | "E_PORT_CONFLICT" | "E_QUORUM_UNSAFE" | "E_ROLE_AMBIGUOUS" | "E_BACKUP_REQUIRED" | "E_STALE_PLAN" | "E_UNSUPPORTED" | "E_TLS" | "E_DRIFT";
            message: string;
            /** Format: uuid */
            requestId: string;
            details?: {
                field: string;
                code: string;
            }[];
        };
        Resource: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            workspaceId: string;
            /** @enum {string} */
            kind: "server" | "network" | "cluster" | "accessPoint" | "exposure" | "backupPolicy";
            generation: number;
            observedGeneration: number | null;
            /** @enum {string} */
            status: "draft" | "provisioning" | "ready" | "degraded" | "unreachable" | "failed" | "deleting" | "deleted";
            /** @enum {string} */
            health: "healthy" | "degraded" | "unhealthy" | "unknown";
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
        };
        Observation: {
            /** Format: uuid */
            resourceId: string;
            /** @enum {string} */
            source: "ssh" | "docker" | "engine" | "proxy" | "provider";
            /** Format: date-time */
            observedAt: string;
            /** Format: date-time */
            receivedAt: string;
            /** Format: date-time */
            expiresAt: string;
            revision: string;
            /** @enum {string} */
            health: "healthy" | "degraded" | "unhealthy" | "unknown";
            /** @enum {string} */
            role?: "primary" | "replica" | "sentinel" | "consensus" | "unknown";
            replicationLagBytes?: number;
        };
        PlanIntent: {
            /** @enum {string} */
            kind: "access.scale";
            /** Format: uuid */
            resourceId: string;
            baseGeneration: number;
            desired: {
                placement: string[];
                settings?: {
                    port: number;
                    healthPort: number;
                    poolPort?: number;
                    maxLagBytes: number;
                    fallbackPrimary: boolean;
                } | {
                    port: number;
                    healthPort: number;
                    /** @enum {string} */
                    poolMode: "session" | "transaction";
                    maxClientConn: number;
                    defaultPoolSize: number;
                    reservePoolSize: number;
                    maxPreparedStatements: number;
                    serverConnectTimeout: number;
                    queryTimeout: number;
                    queryWaitTimeout: number;
                    clientIdleTimeout: number;
                    idleTransactionTimeout: number;
                };
            };
        } | {
            /** @enum {string} */
            kind: "access.retire";
            /** Format: uuid */
            resourceId: string;
            baseGeneration: number;
            desired: Record<string, never>;
        } | {
            /** @enum {string} */
            kind: "service.apply";
            /** Format: uuid */
            resourceId: string;
            baseGeneration: number;
            desired: {
                /** @enum {string} */
                kind: "stateless";
                name: string;
                /** Format: uuid */
                serverId: string;
                image: string;
                containerPort: number;
                publishPort: number | null;
                /** @enum {string} */
                bindIp: "127.0.0.1" | "0.0.0.0";
                volume: {
                    name: string;
                    mountPath: string;
                } | null;
                /** @default [] */
                env: {
                    key: string;
                    value: string;
                }[];
                /** @default [] */
                secrets: {
                    key: string;
                    /** Format: uuid */
                    secretId: string;
                }[];
                /**
                 * @default never
                 * @enum {string}
                 */
                pullPolicy: "never" | "missing";
                /** @default null */
                template: {
                    id: string;
                    version: number;
                } | null;
            };
        } | {
            /** @enum {string} */
            kind: "service.remove";
            /** Format: uuid */
            resourceId: string;
            baseGeneration: number;
        } | {
            /** @enum {string} */
            kind: "cluster.apply";
            /** Format: uuid */
            resourceId: string;
            baseGeneration: number;
            desired: {
                /** @enum {string} */
                engine: "pg";
                name: string;
                /** @enum {string} */
                versionRef: "catalog:postgres-18.7";
                placement: {
                    /** Format: uuid */
                    serverId: string;
                    memberName: string;
                    pgPort: number;
                    patroniPort: number;
                }[];
                consensus: {
                    /** Format: uuid */
                    serverId: string;
                    name: string;
                    clientPort: number;
                    peerPort: number;
                }[];
                replication: {
                    /** @enum {string} */
                    mode: "asynchronous";
                    maximumLagOnFailoverBytes: number;
                } | {
                    /** @enum {string} */
                    mode: "synchronous";
                    synchronousNodeCount: number;
                    strict: boolean;
                    maximumLagOnFailoverBytes: number;
                };
                fencing: {
                    /** @enum {string} */
                    watchdogMode: "off" | "auto" | "required";
                };
                resources: {
                    memoryLimitMiB: number;
                    cpuLimit: number;
                    diskGiB: number;
                };
                tls: {
                    /** @enum {boolean} */
                    enabled: true;
                };
                tuning?: {
                    dcs?: {
                        ttl?: number;
                        loop_wait?: number;
                        retry_timeout?: number;
                    };
                    postgresql?: {
                        parameters?: {
                            max_connections?: number;
                            shared_buffers?: string;
                            work_mem?: string;
                            maintenance_work_mem?: string;
                            effective_cache_size?: string;
                            max_worker_processes?: number;
                            max_parallel_workers?: number;
                            checkpoint_completion_target?: number;
                            checkpoint_timeout?: string;
                            /** @enum {string} */
                            wal_compression?: "off" | "on";
                            wal_keep_size?: string;
                            log_min_duration_statement?: number;
                            /** @enum {string} */
                            log_statement?: "none" | "ddl" | "mod" | "all";
                            log_connections?: boolean;
                            log_disconnections?: boolean;
                            log_lock_waits?: boolean;
                            log_temp_files?: number;
                            log_checkpoints?: boolean;
                            autovacuum?: boolean;
                            autovacuum_max_workers?: number;
                            autovacuum_naptime?: string;
                            autovacuum_vacuum_scale_factor?: number;
                            autovacuum_analyze_scale_factor?: number;
                            random_page_cost?: number;
                            effective_io_concurrency?: number;
                            default_statistics_target?: number;
                            temp_buffers?: string;
                            hot_standby_feedback?: boolean;
                            statement_timeout?: string;
                            lock_timeout?: string;
                            idle_in_transaction_session_timeout?: string;
                            /** @enum {string} */
                            track_functions?: "off" | "pl" | "all";
                        };
                    };
                };
                databases: {
                    name: string;
                    ownerRole: string;
                }[];
            } | {
                /** @enum {string} */
                engine: "redis";
                name: string;
                /** @enum {string} */
                versionRef: "catalog:redis-8.4.10";
                masterSet: string;
                placement: {
                    /** Format: uuid */
                    serverId: string;
                    memberName: string;
                    dataPort: number;
                }[];
                consensus: {
                    /** Format: uuid */
                    serverId: string;
                    name: string;
                    sentinelPort: number;
                }[];
                initialPrimaryHint: string;
                failover: {
                    /** @enum {string} */
                    engine: "sentinel";
                    quorum: number;
                };
                persistence: {
                    /** @enum {boolean} */
                    aof: true;
                    /** @enum {string} */
                    appendfsync: "always" | "everysec" | "no";
                    rdb: boolean;
                } | {
                    /** @enum {boolean} */
                    aof: false;
                    /** @enum {boolean} */
                    rdb: true;
                };
                writeSafety: {
                    minReplicasToWrite: number;
                    minReplicasMaxLagSeconds: number;
                };
                resources: {
                    maxmemoryMiB: number;
                    containerMemoryMiB: number;
                };
                /** @enum {string} */
                evictionPolicy: "noeviction" | "allkeys-lru" | "allkeys-lfu" | "allkeys-random" | "volatile-lru" | "volatile-lfu" | "volatile-random" | "volatile-ttl";
                tls: {
                    /** @enum {boolean} */
                    enabled: true;
                };
                clientUser: string;
                tuning?: {
                    redis?: {
                        timeout?: number;
                        "tcp-keepalive"?: number;
                        hz?: number;
                        "dynamic-hz"?: boolean;
                        maxclients?: number;
                        "lazyfree-lazy-eviction"?: boolean;
                        "lazyfree-lazy-expire"?: boolean;
                        "lazyfree-lazy-server-del"?: boolean;
                        "lazyfree-lazy-user-del"?: boolean;
                        "lazyfree-lazy-user-flush"?: boolean;
                        "slowlog-log-slower-than"?: number;
                        "slowlog-max-len"?: number;
                        "latency-monitor-threshold"?: number;
                        "notify-keyspace-events"?: string;
                        activerehashing?: boolean;
                        "maxmemory-samples"?: number;
                        activedefrag?: boolean;
                    };
                    sentinel?: {
                        "down-after-milliseconds"?: number;
                        "failover-timeout"?: number;
                        "parallel-syncs"?: number;
                    };
                };
            };
        } | {
            /** @enum {string} */
            kind: "cluster.switchover";
            /** Format: uuid */
            resourceId: string;
            baseGeneration: number;
            desired: {
                targetMember: string;
            };
        } | {
            /** @enum {string} */
            kind: "cluster.restart";
            /** Format: uuid */
            resourceId: string;
            baseGeneration: number;
            desired: {
                targetMember: string;
            };
        } | {
            /** @enum {string} */
            kind: "cluster.config";
            /** Format: uuid */
            resourceId: string;
            baseGeneration: number;
            desired: {
                /** @enum {string} */
                engine: "pg";
                name: string;
                /** @enum {string} */
                versionRef: "catalog:postgres-18.7";
                placement: {
                    /** Format: uuid */
                    serverId: string;
                    memberName: string;
                    pgPort: number;
                    patroniPort: number;
                }[];
                consensus: {
                    /** Format: uuid */
                    serverId: string;
                    name: string;
                    clientPort: number;
                    peerPort: number;
                }[];
                replication: {
                    /** @enum {string} */
                    mode: "asynchronous";
                    maximumLagOnFailoverBytes: number;
                } | {
                    /** @enum {string} */
                    mode: "synchronous";
                    synchronousNodeCount: number;
                    strict: boolean;
                    maximumLagOnFailoverBytes: number;
                };
                fencing: {
                    /** @enum {string} */
                    watchdogMode: "off" | "auto" | "required";
                };
                resources: {
                    memoryLimitMiB: number;
                    cpuLimit: number;
                    diskGiB: number;
                };
                tls: {
                    /** @enum {boolean} */
                    enabled: true;
                };
                tuning?: {
                    dcs?: {
                        ttl?: number;
                        loop_wait?: number;
                        retry_timeout?: number;
                    };
                    postgresql?: {
                        parameters?: {
                            max_connections?: number;
                            shared_buffers?: string;
                            work_mem?: string;
                            maintenance_work_mem?: string;
                            effective_cache_size?: string;
                            max_worker_processes?: number;
                            max_parallel_workers?: number;
                            checkpoint_completion_target?: number;
                            checkpoint_timeout?: string;
                            /** @enum {string} */
                            wal_compression?: "off" | "on";
                            wal_keep_size?: string;
                            log_min_duration_statement?: number;
                            /** @enum {string} */
                            log_statement?: "none" | "ddl" | "mod" | "all";
                            log_connections?: boolean;
                            log_disconnections?: boolean;
                            log_lock_waits?: boolean;
                            log_temp_files?: number;
                            log_checkpoints?: boolean;
                            autovacuum?: boolean;
                            autovacuum_max_workers?: number;
                            autovacuum_naptime?: string;
                            autovacuum_vacuum_scale_factor?: number;
                            autovacuum_analyze_scale_factor?: number;
                            random_page_cost?: number;
                            effective_io_concurrency?: number;
                            default_statistics_target?: number;
                            temp_buffers?: string;
                            hot_standby_feedback?: boolean;
                            statement_timeout?: string;
                            lock_timeout?: string;
                            idle_in_transaction_session_timeout?: string;
                            /** @enum {string} */
                            track_functions?: "off" | "pl" | "all";
                        };
                    };
                };
                databases: {
                    name: string;
                    ownerRole: string;
                }[];
            } | {
                /** @enum {string} */
                engine: "redis";
                name: string;
                /** @enum {string} */
                versionRef: "catalog:redis-8.4.10";
                masterSet: string;
                placement: {
                    /** Format: uuid */
                    serverId: string;
                    memberName: string;
                    dataPort: number;
                }[];
                consensus: {
                    /** Format: uuid */
                    serverId: string;
                    name: string;
                    sentinelPort: number;
                }[];
                initialPrimaryHint: string;
                failover: {
                    /** @enum {string} */
                    engine: "sentinel";
                    quorum: number;
                };
                persistence: {
                    /** @enum {boolean} */
                    aof: true;
                    /** @enum {string} */
                    appendfsync: "always" | "everysec" | "no";
                    rdb: boolean;
                } | {
                    /** @enum {boolean} */
                    aof: false;
                    /** @enum {boolean} */
                    rdb: true;
                };
                writeSafety: {
                    minReplicasToWrite: number;
                    minReplicasMaxLagSeconds: number;
                };
                resources: {
                    maxmemoryMiB: number;
                    containerMemoryMiB: number;
                };
                /** @enum {string} */
                evictionPolicy: "noeviction" | "allkeys-lru" | "allkeys-lfu" | "allkeys-random" | "volatile-lru" | "volatile-lfu" | "volatile-random" | "volatile-ttl";
                tls: {
                    /** @enum {boolean} */
                    enabled: true;
                };
                clientUser: string;
                tuning?: {
                    redis?: {
                        timeout?: number;
                        "tcp-keepalive"?: number;
                        hz?: number;
                        "dynamic-hz"?: boolean;
                        maxclients?: number;
                        "lazyfree-lazy-eviction"?: boolean;
                        "lazyfree-lazy-expire"?: boolean;
                        "lazyfree-lazy-server-del"?: boolean;
                        "lazyfree-lazy-user-del"?: boolean;
                        "lazyfree-lazy-user-flush"?: boolean;
                        "slowlog-log-slower-than"?: number;
                        "slowlog-max-len"?: number;
                        "latency-monitor-threshold"?: number;
                        "notify-keyspace-events"?: string;
                        activerehashing?: boolean;
                        "maxmemory-samples"?: number;
                        activedefrag?: boolean;
                    };
                    sentinel?: {
                        "down-after-milliseconds"?: number;
                        "failover-timeout"?: number;
                        "parallel-syncs"?: number;
                    };
                };
            };
        } | {
            /** @enum {string} */
            kind: "cluster.reload";
            /** Format: uuid */
            resourceId: string;
            baseGeneration: number;
            desired: Record<string, never>;
        };
        Plan: {
            /** Format: uuid */
            planId: string;
            /** Format: uuid */
            resourceId: string;
            baseGeneration: number;
            /** Format: date-time */
            expiresAt: string;
            specHash: string;
            topologyDiff: {
                added: string[];
                removedAfterDrain: string[];
            };
            steps: {
                id: string;
                dependsOn: string[];
                actionKind: string;
                /** @enum {string} */
                safetyClass: "read" | "reversible" | "compensable" | "forward-only" | "destructive";
            }[];
            risks: string[];
            blockingChecks: ("E_INVALID_REQUEST" | "E_UNAUTHORIZED" | "E_FORBIDDEN" | "E_NOT_FOUND" | "E_CONFLICT" | "E_RATE_LIMIT" | "E_UNAVAILABLE" | "E_PREFLIGHT_INVALID" | "E_SSH_UNREACHABLE" | "E_SSH_HOST_KEY_UNKNOWN" | "E_SSH_HOST_KEY_CHANGED" | "E_SSH_AUTH" | "E_SSH_PERMISSION" | "E_REMOTE_UNKNOWN" | "E_PORT_CONFLICT" | "E_QUORUM_UNSAFE" | "E_ROLE_AMBIGUOUS" | "E_BACKUP_REQUIRED" | "E_STALE_PLAN" | "E_UNSUPPORTED" | "E_TLS" | "E_DRIFT")[];
            blockingDetails?: {
                /** @enum {string} */
                code: "E_INVALID_REQUEST" | "E_UNAUTHORIZED" | "E_FORBIDDEN" | "E_NOT_FOUND" | "E_CONFLICT" | "E_RATE_LIMIT" | "E_UNAVAILABLE" | "E_PREFLIGHT_INVALID" | "E_SSH_UNREACHABLE" | "E_SSH_HOST_KEY_UNKNOWN" | "E_SSH_HOST_KEY_CHANGED" | "E_SSH_AUTH" | "E_SSH_PERMISSION" | "E_REMOTE_UNKNOWN" | "E_PORT_CONFLICT" | "E_QUORUM_UNSAFE" | "E_ROLE_AMBIGUOUS" | "E_BACKUP_REQUIRED" | "E_STALE_PLAN" | "E_UNSUPPORTED" | "E_TLS" | "E_DRIFT";
                message: string;
            }[];
            /** @enum {string} */
            requiredConfirmation: "none" | "approve" | "re-auth";
        };
        ApplyPlan: {
            specHash: string;
            baseGeneration: number;
            approval?: {
                /** @enum {boolean} */
                confirmed: true;
            };
        };
        AcceptedOperation: {
            /** Format: uuid */
            operationId: string;
            statusUrl: string;
        };
        Operation: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            planId: string;
            kind?: string;
            /** @enum {string} */
            state: "queued" | "running" | "waiting_connection" | "waiting_operator" | "succeeded" | "failed" | "canceled" | "blocked";
            resourceKind?: string;
            /** Format: uuid */
            resourceId?: string;
            resourceGeneration?: number;
            cancelRequested?: boolean;
            /** @enum {string} */
            errorCode?: "E_INVALID_REQUEST" | "E_UNAUTHORIZED" | "E_FORBIDDEN" | "E_NOT_FOUND" | "E_CONFLICT" | "E_RATE_LIMIT" | "E_UNAVAILABLE" | "E_PREFLIGHT_INVALID" | "E_SSH_UNREACHABLE" | "E_SSH_HOST_KEY_UNKNOWN" | "E_SSH_HOST_KEY_CHANGED" | "E_SSH_AUTH" | "E_SSH_PERMISSION" | "E_REMOTE_UNKNOWN" | "E_PORT_CONFLICT" | "E_QUORUM_UNSAFE" | "E_ROLE_AMBIGUOUS" | "E_BACKUP_REQUIRED" | "E_STALE_PLAN" | "E_UNSUPPORTED" | "E_TLS" | "E_DRIFT";
            errorMessage?: string;
            /** Format: date-time */
            createdAt?: string;
            /** Format: date-time */
            startedAt?: string | null;
            /** Format: date-time */
            finishedAt?: string | null;
            steps: {
                id: string;
                /** @enum {string} */
                state: "pending" | "running" | "succeeded" | "failed" | "skipped" | "unknown";
                actionKind?: string;
                attempt?: number;
                dependsOn?: string[];
                /** Format: uuid */
                remoteActionId?: string | null;
                error?: {
                    /** @enum {string} */
                    code: "E_INVALID_REQUEST" | "E_UNAUTHORIZED" | "E_FORBIDDEN" | "E_NOT_FOUND" | "E_CONFLICT" | "E_RATE_LIMIT" | "E_UNAVAILABLE" | "E_PREFLIGHT_INVALID" | "E_SSH_UNREACHABLE" | "E_SSH_HOST_KEY_UNKNOWN" | "E_SSH_HOST_KEY_CHANGED" | "E_SSH_AUTH" | "E_SSH_PERMISSION" | "E_REMOTE_UNKNOWN" | "E_PORT_CONFLICT" | "E_QUORUM_UNSAFE" | "E_ROLE_AMBIGUOUS" | "E_BACKUP_REQUIRED" | "E_STALE_PLAN" | "E_UNSUPPORTED" | "E_TLS" | "E_DRIFT";
                    message: string;
                    /** Format: uuid */
                    requestId: string;
                    details?: {
                        field: string;
                        code: string;
                    }[];
                };
            }[];
        };
        OperationEvent: {
            id: number;
            type: string;
            /** Format: uuid */
            operationId: string;
            payload: {
                [key: string]: unknown;
            };
            /** Format: date-time */
            createdAt: string;
        };
        DeploymentTemplatePlanRequest: {
            /** Format: uuid */
            resourceId: string;
            baseGeneration: number;
            name: string;
            /** Format: uuid */
            serverId: string;
            publishPort: number | null;
            /** @enum {string} */
            bindIp: "127.0.0.1" | "0.0.0.0";
            /** @default {} */
            env: {
                [key: string]: string;
            };
            /** @default {} */
            secrets: {
                [key: string]: string;
            };
        };
        DeploymentVolumePurgeRequest: {
            confirmation: string;
            reason?: string;
        };
        DeploymentVolumePurge: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            deploymentId: string;
            /** @enum {string} */
            status: "queued" | "running" | "succeeded" | "failed";
            reason: string | null;
            volumes: {
                /** Format: uuid */
                serverId: string;
                serverName: string;
                name: string;
                lifecycle: string;
            }[];
            /** Format: uuid */
            requestedBy: string;
            result: {
                [key: string]: unknown;
            } | null;
            error: string | null;
            /** Format: date-time */
            startedAt: string | null;
            /** Format: date-time */
            finishedAt: string | null;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    listAccessPoints: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Access points */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            generation: number;
                            clusterName: string;
                            spec: {
                                name: string;
                                /** Format: uuid */
                                clusterId: string;
                                /** @enum {string} */
                                kind: "haproxy";
                                /** @enum {string} */
                                target: "write" | "read";
                                settings: {
                                    port: number;
                                    healthPort: number;
                                    poolPort?: number;
                                    maxLagBytes: number;
                                    fallbackPrimary: boolean;
                                };
                            } | {
                                name: string;
                                /** Format: uuid */
                                clusterId: string;
                                /** @enum {string} */
                                kind: "pgbouncer";
                                /** @enum {string} */
                                target: "write";
                                upstream: {
                                    /** @enum {string} */
                                    kind: "access";
                                    /** Format: uuid */
                                    accessPointId: string;
                                } | {
                                    /** @enum {string} */
                                    kind: "external";
                                    host: string;
                                    port: number;
                                    /** @enum {boolean} */
                                    roleAware: true;
                                };
                                settings: {
                                    port: number;
                                    healthPort: number;
                                    /** @enum {string} */
                                    poolMode: "session" | "transaction";
                                    maxClientConn: number;
                                    defaultPoolSize: number;
                                    reservePoolSize: number;
                                    maxPreparedStatements: number;
                                    serverConnectTimeout: number;
                                    queryTimeout: number;
                                    queryWaitTimeout: number;
                                    clientIdleTimeout: number;
                                    idleTransactionTimeout: number;
                                };
                            } | {
                                name: string;
                                /** Format: uuid */
                                clusterId: string;
                                /** @enum {string} */
                                kind: "direct_admin";
                                /** @enum {string} */
                                target: "admin";
                            } | {
                                name: string;
                                /** Format: uuid */
                                clusterId: string;
                                /** @enum {string} */
                                kind: "sentinel_native";
                                /** @enum {string} */
                                target: "sentinel";
                            };
                            lifecycle: string;
                            /** Format: uuid */
                            operationId: string | null;
                            endpoints: {
                                host: string;
                                port: number;
                                name: string;
                                failureDomain: string | null;
                                healthPort?: number;
                                /** @enum {string} */
                                health: "unknown" | "healthy" | "unhealthy" | "stale";
                                /** Format: date-time */
                                checkedAt: string | null;
                                revision: number | null;
                            }[];
                            placement: string[];
                            warnings: string[];
                            exposures: {
                                /** Format: uuid */
                                id: string;
                                kind: string;
                                status: string;
                                generation: number;
                                endpoint: string | null;
                                /** Format: date-time */
                                verifiedAt: string | null;
                            }[];
                            masterSet: string | null;
                            upstream: {
                                /** @enum {string} */
                                kind: "access" | "external";
                                /** Format: uuid */
                                id: string | null;
                                name: string;
                                host: string | null;
                                port: number | null;
                                status: string | null;
                            } | null;
                            budget: {
                                maxConnections: number;
                                adminReserve: number;
                                directReserve: number;
                                perReplica: number;
                                pooledMax: number;
                                remaining: number;
                                sufficient: boolean;
                            } | null;
                        }[];
                        nextCursor: unknown;
                    };
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    createAccessPoint: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    name: string;
                    /** Format: uuid */
                    clusterId: string;
                    /** @enum {string} */
                    kind: "haproxy";
                    /** @enum {string} */
                    target: "write" | "read";
                    settings: {
                        port: number;
                        healthPort: number;
                        poolPort?: number;
                        maxLagBytes: number;
                        fallbackPrimary: boolean;
                    };
                } | {
                    name: string;
                    /** Format: uuid */
                    clusterId: string;
                    /** @enum {string} */
                    kind: "pgbouncer";
                    /** @enum {string} */
                    target: "write";
                    upstream: {
                        /** @enum {string} */
                        kind: "access";
                        /** Format: uuid */
                        accessPointId: string;
                    } | {
                        /** @enum {string} */
                        kind: "external";
                        host: string;
                        port: number;
                        /** @enum {boolean} */
                        roleAware: true;
                    };
                    settings: {
                        port: number;
                        healthPort: number;
                        /** @enum {string} */
                        poolMode: "session" | "transaction";
                        maxClientConn: number;
                        defaultPoolSize: number;
                        reservePoolSize: number;
                        maxPreparedStatements: number;
                        serverConnectTimeout: number;
                        queryTimeout: number;
                        queryWaitTimeout: number;
                        clientIdleTimeout: number;
                        idleTransactionTimeout: number;
                    };
                } | {
                    name: string;
                    /** Format: uuid */
                    clusterId: string;
                    /** @enum {string} */
                    kind: "direct_admin";
                    /** @enum {string} */
                    target: "admin";
                } | {
                    name: string;
                    /** Format: uuid */
                    clusterId: string;
                    /** @enum {string} */
                    kind: "sentinel_native";
                    /** @enum {string} */
                    target: "sentinel";
                };
            };
        };
        responses: {
            /** @description Access point draft */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        generation: number;
                        clusterName: string;
                        spec: {
                            name: string;
                            /** Format: uuid */
                            clusterId: string;
                            /** @enum {string} */
                            kind: "haproxy";
                            /** @enum {string} */
                            target: "write" | "read";
                            settings: {
                                port: number;
                                healthPort: number;
                                poolPort?: number;
                                maxLagBytes: number;
                                fallbackPrimary: boolean;
                            };
                        } | {
                            name: string;
                            /** Format: uuid */
                            clusterId: string;
                            /** @enum {string} */
                            kind: "pgbouncer";
                            /** @enum {string} */
                            target: "write";
                            upstream: {
                                /** @enum {string} */
                                kind: "access";
                                /** Format: uuid */
                                accessPointId: string;
                            } | {
                                /** @enum {string} */
                                kind: "external";
                                host: string;
                                port: number;
                                /** @enum {boolean} */
                                roleAware: true;
                            };
                            settings: {
                                port: number;
                                healthPort: number;
                                /** @enum {string} */
                                poolMode: "session" | "transaction";
                                maxClientConn: number;
                                defaultPoolSize: number;
                                reservePoolSize: number;
                                maxPreparedStatements: number;
                                serverConnectTimeout: number;
                                queryTimeout: number;
                                queryWaitTimeout: number;
                                clientIdleTimeout: number;
                                idleTransactionTimeout: number;
                            };
                        } | {
                            name: string;
                            /** Format: uuid */
                            clusterId: string;
                            /** @enum {string} */
                            kind: "direct_admin";
                            /** @enum {string} */
                            target: "admin";
                        } | {
                            name: string;
                            /** Format: uuid */
                            clusterId: string;
                            /** @enum {string} */
                            kind: "sentinel_native";
                            /** @enum {string} */
                            target: "sentinel";
                        };
                        lifecycle: string;
                        /** Format: uuid */
                        operationId: string | null;
                        endpoints: {
                            host: string;
                            port: number;
                            name: string;
                            failureDomain: string | null;
                            healthPort?: number;
                            /** @enum {string} */
                            health: "unknown" | "healthy" | "unhealthy" | "stale";
                            /** Format: date-time */
                            checkedAt: string | null;
                            revision: number | null;
                        }[];
                        placement: string[];
                        warnings: string[];
                        exposures: {
                            /** Format: uuid */
                            id: string;
                            kind: string;
                            status: string;
                            generation: number;
                            endpoint: string | null;
                            /** Format: date-time */
                            verifiedAt: string | null;
                        }[];
                        masterSet: string | null;
                        upstream: {
                            /** @enum {string} */
                            kind: "access" | "external";
                            /** Format: uuid */
                            id: string | null;
                            name: string;
                            host: string | null;
                            port: number | null;
                            status: string | null;
                        } | null;
                        budget: {
                            maxConnections: number;
                            adminReserve: number;
                            directReserve: number;
                            perReplica: number;
                            pooledMax: number;
                            remaining: number;
                            sufficient: boolean;
                        } | null;
                    };
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    getAccessPoint: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Access point */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        generation: number;
                        clusterName: string;
                        spec: {
                            name: string;
                            /** Format: uuid */
                            clusterId: string;
                            /** @enum {string} */
                            kind: "haproxy";
                            /** @enum {string} */
                            target: "write" | "read";
                            settings: {
                                port: number;
                                healthPort: number;
                                poolPort?: number;
                                maxLagBytes: number;
                                fallbackPrimary: boolean;
                            };
                        } | {
                            name: string;
                            /** Format: uuid */
                            clusterId: string;
                            /** @enum {string} */
                            kind: "pgbouncer";
                            /** @enum {string} */
                            target: "write";
                            upstream: {
                                /** @enum {string} */
                                kind: "access";
                                /** Format: uuid */
                                accessPointId: string;
                            } | {
                                /** @enum {string} */
                                kind: "external";
                                host: string;
                                port: number;
                                /** @enum {boolean} */
                                roleAware: true;
                            };
                            settings: {
                                port: number;
                                healthPort: number;
                                /** @enum {string} */
                                poolMode: "session" | "transaction";
                                maxClientConn: number;
                                defaultPoolSize: number;
                                reservePoolSize: number;
                                maxPreparedStatements: number;
                                serverConnectTimeout: number;
                                queryTimeout: number;
                                queryWaitTimeout: number;
                                clientIdleTimeout: number;
                                idleTransactionTimeout: number;
                            };
                        } | {
                            name: string;
                            /** Format: uuid */
                            clusterId: string;
                            /** @enum {string} */
                            kind: "direct_admin";
                            /** @enum {string} */
                            target: "admin";
                        } | {
                            name: string;
                            /** Format: uuid */
                            clusterId: string;
                            /** @enum {string} */
                            kind: "sentinel_native";
                            /** @enum {string} */
                            target: "sentinel";
                        };
                        lifecycle: string;
                        /** Format: uuid */
                        operationId: string | null;
                        endpoints: {
                            host: string;
                            port: number;
                            name: string;
                            failureDomain: string | null;
                            healthPort?: number;
                            /** @enum {string} */
                            health: "unknown" | "healthy" | "unhealthy" | "stale";
                            /** Format: date-time */
                            checkedAt: string | null;
                            revision: number | null;
                        }[];
                        placement: string[];
                        warnings: string[];
                        exposures: {
                            /** Format: uuid */
                            id: string;
                            kind: string;
                            status: string;
                            generation: number;
                            endpoint: string | null;
                            /** Format: date-time */
                            verifiedAt: string | null;
                        }[];
                        masterSet: string | null;
                        upstream: {
                            /** @enum {string} */
                            kind: "access" | "external";
                            /** Format: uuid */
                            id: string | null;
                            name: string;
                            host: string | null;
                            port: number | null;
                            status: string | null;
                        } | null;
                        budget: {
                            maxConnections: number;
                            adminReserve: number;
                            directReserve: number;
                            perReplica: number;
                            pooledMax: number;
                            remaining: number;
                            sufficient: boolean;
                        } | null;
                    };
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Access point not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    getAccessPointCa: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Public certificate bundle */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/x-pem-file": string;
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Certificate not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    createAccessChain: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    clusterId: string;
                    name: string;
                    haproxyPlacement: string[];
                    poolPlacement: string[];
                    haproxySettings: {
                        port: number;
                        healthPort: number;
                        poolPort?: number;
                        maxLagBytes: number;
                        fallbackPrimary: boolean;
                    };
                    poolSettings: {
                        port: number;
                        healthPort: number;
                        /** @enum {string} */
                        poolMode: "session" | "transaction";
                        maxClientConn: number;
                        defaultPoolSize: number;
                        reservePoolSize: number;
                        maxPreparedStatements: number;
                        serverConnectTimeout: number;
                        queryTimeout: number;
                        queryWaitTimeout: number;
                        clientIdleTimeout: number;
                        idleTransactionTimeout: number;
                    };
                };
            };
        };
        responses: {
            /** @description Linked HAProxy and PgBouncer drafts */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        upstream: {
                            /** Format: uuid */
                            id: string;
                            generation: number;
                            clusterName: string;
                            spec: {
                                name: string;
                                /** Format: uuid */
                                clusterId: string;
                                /** @enum {string} */
                                kind: "haproxy";
                                /** @enum {string} */
                                target: "write" | "read";
                                settings: {
                                    port: number;
                                    healthPort: number;
                                    poolPort?: number;
                                    maxLagBytes: number;
                                    fallbackPrimary: boolean;
                                };
                            } | {
                                name: string;
                                /** Format: uuid */
                                clusterId: string;
                                /** @enum {string} */
                                kind: "pgbouncer";
                                /** @enum {string} */
                                target: "write";
                                upstream: {
                                    /** @enum {string} */
                                    kind: "access";
                                    /** Format: uuid */
                                    accessPointId: string;
                                } | {
                                    /** @enum {string} */
                                    kind: "external";
                                    host: string;
                                    port: number;
                                    /** @enum {boolean} */
                                    roleAware: true;
                                };
                                settings: {
                                    port: number;
                                    healthPort: number;
                                    /** @enum {string} */
                                    poolMode: "session" | "transaction";
                                    maxClientConn: number;
                                    defaultPoolSize: number;
                                    reservePoolSize: number;
                                    maxPreparedStatements: number;
                                    serverConnectTimeout: number;
                                    queryTimeout: number;
                                    queryWaitTimeout: number;
                                    clientIdleTimeout: number;
                                    idleTransactionTimeout: number;
                                };
                            } | {
                                name: string;
                                /** Format: uuid */
                                clusterId: string;
                                /** @enum {string} */
                                kind: "direct_admin";
                                /** @enum {string} */
                                target: "admin";
                            } | {
                                name: string;
                                /** Format: uuid */
                                clusterId: string;
                                /** @enum {string} */
                                kind: "sentinel_native";
                                /** @enum {string} */
                                target: "sentinel";
                            };
                            lifecycle: string;
                            /** Format: uuid */
                            operationId: string | null;
                            endpoints: {
                                host: string;
                                port: number;
                                name: string;
                                failureDomain: string | null;
                                healthPort?: number;
                                /** @enum {string} */
                                health: "unknown" | "healthy" | "unhealthy" | "stale";
                                /** Format: date-time */
                                checkedAt: string | null;
                                revision: number | null;
                            }[];
                            placement: string[];
                            warnings: string[];
                            exposures: {
                                /** Format: uuid */
                                id: string;
                                kind: string;
                                status: string;
                                generation: number;
                                endpoint: string | null;
                                /** Format: date-time */
                                verifiedAt: string | null;
                            }[];
                            masterSet: string | null;
                            upstream: {
                                /** @enum {string} */
                                kind: "access" | "external";
                                /** Format: uuid */
                                id: string | null;
                                name: string;
                                host: string | null;
                                port: number | null;
                                status: string | null;
                            } | null;
                            budget: {
                                maxConnections: number;
                                adminReserve: number;
                                directReserve: number;
                                perReplica: number;
                                pooledMax: number;
                                remaining: number;
                                sufficient: boolean;
                            } | null;
                        };
                        pool: {
                            /** Format: uuid */
                            id: string;
                            generation: number;
                            clusterName: string;
                            spec: {
                                name: string;
                                /** Format: uuid */
                                clusterId: string;
                                /** @enum {string} */
                                kind: "haproxy";
                                /** @enum {string} */
                                target: "write" | "read";
                                settings: {
                                    port: number;
                                    healthPort: number;
                                    poolPort?: number;
                                    maxLagBytes: number;
                                    fallbackPrimary: boolean;
                                };
                            } | {
                                name: string;
                                /** Format: uuid */
                                clusterId: string;
                                /** @enum {string} */
                                kind: "pgbouncer";
                                /** @enum {string} */
                                target: "write";
                                upstream: {
                                    /** @enum {string} */
                                    kind: "access";
                                    /** Format: uuid */
                                    accessPointId: string;
                                } | {
                                    /** @enum {string} */
                                    kind: "external";
                                    host: string;
                                    port: number;
                                    /** @enum {boolean} */
                                    roleAware: true;
                                };
                                settings: {
                                    port: number;
                                    healthPort: number;
                                    /** @enum {string} */
                                    poolMode: "session" | "transaction";
                                    maxClientConn: number;
                                    defaultPoolSize: number;
                                    reservePoolSize: number;
                                    maxPreparedStatements: number;
                                    serverConnectTimeout: number;
                                    queryTimeout: number;
                                    queryWaitTimeout: number;
                                    clientIdleTimeout: number;
                                    idleTransactionTimeout: number;
                                };
                            } | {
                                name: string;
                                /** Format: uuid */
                                clusterId: string;
                                /** @enum {string} */
                                kind: "direct_admin";
                                /** @enum {string} */
                                target: "admin";
                            } | {
                                name: string;
                                /** Format: uuid */
                                clusterId: string;
                                /** @enum {string} */
                                kind: "sentinel_native";
                                /** @enum {string} */
                                target: "sentinel";
                            };
                            lifecycle: string;
                            /** Format: uuid */
                            operationId: string | null;
                            endpoints: {
                                host: string;
                                port: number;
                                name: string;
                                failureDomain: string | null;
                                healthPort?: number;
                                /** @enum {string} */
                                health: "unknown" | "healthy" | "unhealthy" | "stale";
                                /** Format: date-time */
                                checkedAt: string | null;
                                revision: number | null;
                            }[];
                            placement: string[];
                            warnings: string[];
                            exposures: {
                                /** Format: uuid */
                                id: string;
                                kind: string;
                                status: string;
                                generation: number;
                                endpoint: string | null;
                                /** Format: date-time */
                                verifiedAt: string | null;
                            }[];
                            masterSet: string | null;
                            upstream: {
                                /** @enum {string} */
                                kind: "access" | "external";
                                /** Format: uuid */
                                id: string | null;
                                name: string;
                                host: string | null;
                                port: number | null;
                                status: string | null;
                            } | null;
                            budget: {
                                maxConnections: number;
                                adminReserve: number;
                                directReserve: number;
                                perReplica: number;
                                pooledMax: number;
                                remaining: number;
                                sufficient: boolean;
                            } | null;
                        };
                    };
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    listExposures: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Exposures */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            accessPointId: string;
                            accessPointName: string;
                            /** Format: uuid */
                            clusterId: string;
                            clusterName: string;
                            clusterEngine: string;
                            /** @enum {string} */
                            kind: "private" | "direct" | "tcp_lb" | "dns_lb" | "vip";
                            hostname: string | null;
                            port: number | null;
                            /** @enum {string|null} */
                            tlsMode: "passthrough" | "terminate" | null;
                            endpoint: string | null;
                            generation: number;
                            status: string;
                            /** Format: date-time */
                            verifiedAt: string | null;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            updatedAt: string;
                            warnings: string[];
                            backends: {
                                /** Format: uuid */
                                serverId: string;
                                serverName: string;
                                failureDomain: string | null;
                                host: string;
                                port: number;
                                healthPort: number | null;
                                /** @enum {string} */
                                health: "unknown" | "healthy" | "unhealthy" | "stale";
                            }[];
                            loadBalancer: {
                                mode: string;
                                modeType: string;
                                providerStatus: string | null;
                                /** Format: uuid */
                                manualConfirmedOperationId: string | null;
                                /** Format: date-time */
                                manualConfirmedAt: string | null;
                            } | null;
                        }[];
                        nextCursor: unknown;
                    };
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    createExposure: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    accessPointId: string;
                    /** @enum {string} */
                    kind: "tcp_lb";
                    hostname: string;
                    port: number;
                    /** @enum {string} */
                    tlsMode: "passthrough" | "terminate";
                    health: {
                        /** @enum {string} */
                        kind: "http-functional";
                        path: string;
                        intervalSeconds: number;
                    };
                } | {
                    /** Format: uuid */
                    accessPointId: string;
                    /** @enum {string} */
                    kind: "dns_lb";
                    hostname: string;
                    port: number;
                    /** @enum {string} */
                    tlsMode: "passthrough" | "terminate";
                    health: {
                        /** @enum {string} */
                        kind: "http-functional";
                        path: string;
                        intervalSeconds: number;
                    };
                } | {
                    /** Format: uuid */
                    accessPointId: string;
                    /** @enum {string} */
                    kind: "vip";
                    hostname: string | null;
                    port: number;
                    /** @enum {string} */
                    tlsMode: "passthrough" | "terminate";
                    health: {
                        /** @enum {string} */
                        kind: "http-functional";
                        path: string;
                        intervalSeconds: number;
                    };
                    notes: string;
                };
            };
        };
        responses: {
            /** @description Exposure configured */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        accessPointId: string;
                        accessPointName: string;
                        /** Format: uuid */
                        clusterId: string;
                        clusterName: string;
                        clusterEngine: string;
                        /** @enum {string} */
                        kind: "private" | "direct" | "tcp_lb" | "dns_lb" | "vip";
                        hostname: string | null;
                        port: number | null;
                        /** @enum {string|null} */
                        tlsMode: "passthrough" | "terminate" | null;
                        endpoint: string | null;
                        generation: number;
                        status: string;
                        /** Format: date-time */
                        verifiedAt: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        warnings: string[];
                        backends: {
                            /** Format: uuid */
                            serverId: string;
                            serverName: string;
                            failureDomain: string | null;
                            host: string;
                            port: number;
                            healthPort: number | null;
                            /** @enum {string} */
                            health: "unknown" | "healthy" | "unhealthy" | "stale";
                        }[];
                        loadBalancer: {
                            mode: string;
                            modeType: string;
                            providerStatus: string | null;
                            /** Format: uuid */
                            manualConfirmedOperationId: string | null;
                            /** Format: date-time */
                            manualConfirmedAt: string | null;
                        } | null;
                    };
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    getExposure: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Exposure */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        accessPointId: string;
                        accessPointName: string;
                        /** Format: uuid */
                        clusterId: string;
                        clusterName: string;
                        clusterEngine: string;
                        /** @enum {string} */
                        kind: "private" | "direct" | "tcp_lb" | "dns_lb" | "vip";
                        hostname: string | null;
                        port: number | null;
                        /** @enum {string|null} */
                        tlsMode: "passthrough" | "terminate" | null;
                        endpoint: string | null;
                        generation: number;
                        status: string;
                        /** Format: date-time */
                        verifiedAt: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        warnings: string[];
                        backends: {
                            /** Format: uuid */
                            serverId: string;
                            serverName: string;
                            failureDomain: string | null;
                            host: string;
                            port: number;
                            healthPort: number | null;
                            /** @enum {string} */
                            health: "unknown" | "healthy" | "unhealthy" | "stale";
                        }[];
                        loadBalancer: {
                            mode: string;
                            modeType: string;
                            providerStatus: string | null;
                            /** Format: uuid */
                            manualConfirmedOperationId: string | null;
                            /** Format: date-time */
                            manualConfirmedAt: string | null;
                        } | null;
                    };
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Exposure not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    updateExposure: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    baseGeneration: number;
                    hostname?: string;
                    port?: number;
                    /** @enum {string} */
                    tlsMode?: "passthrough" | "terminate";
                    health?: {
                        /** @enum {string} */
                        kind: "http-functional";
                        path: string;
                        intervalSeconds: number;
                    };
                    notes?: string;
                    /** @enum {boolean} */
                    retired?: true;
                };
            };
        };
        responses: {
            /** @description Exposure updated */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        accessPointId: string;
                        accessPointName: string;
                        /** Format: uuid */
                        clusterId: string;
                        clusterName: string;
                        clusterEngine: string;
                        /** @enum {string} */
                        kind: "private" | "direct" | "tcp_lb" | "dns_lb" | "vip";
                        hostname: string | null;
                        port: number | null;
                        /** @enum {string|null} */
                        tlsMode: "passthrough" | "terminate" | null;
                        endpoint: string | null;
                        generation: number;
                        status: string;
                        /** Format: date-time */
                        verifiedAt: string | null;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                        warnings: string[];
                        backends: {
                            /** Format: uuid */
                            serverId: string;
                            serverName: string;
                            failureDomain: string | null;
                            host: string;
                            port: number;
                            healthPort: number | null;
                            /** @enum {string} */
                            health: "unknown" | "healthy" | "unhealthy" | "stale";
                        }[];
                        loadBalancer: {
                            mode: string;
                            modeType: string;
                            providerStatus: string | null;
                            /** Format: uuid */
                            manualConfirmedOperationId: string | null;
                            /** Format: date-time */
                            manualConfirmedAt: string | null;
                        } | null;
                    };
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    exportExposureGuide: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Exposure guide */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        exposureId: string;
                        /** @enum {string} */
                        kind: "private" | "direct" | "tcp_lb" | "dns_lb" | "vip";
                        title: string;
                        endpoint: string;
                        backends: {
                            /** Format: uuid */
                            serverId: string;
                            serverName: string;
                            failureDomain: string | null;
                            host: string;
                            port: number;
                            healthPort: number | null;
                            /** @enum {string} */
                            health: "unknown" | "healthy" | "unhealthy" | "stale";
                        }[];
                        tls: {
                            mode: string;
                            instructions: string[];
                        };
                        firewall: string[];
                        health: {
                            path: string;
                            intervalSeconds: number;
                        };
                        checklist: string[];
                        warnings: string[];
                        snippets: {
                            label: string;
                            text: string;
                        }[];
                    };
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    verifyExposure: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    confirmBackendRemoval?: boolean;
                    /** Format: uuid */
                    operationId?: string;
                    probeHost?: string;
                    probePort?: number;
                };
            };
        };
        responses: {
            /** @description Exposure verified */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        exposure: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            accessPointId: string;
                            accessPointName: string;
                            /** Format: uuid */
                            clusterId: string;
                            clusterName: string;
                            clusterEngine: string;
                            /** @enum {string} */
                            kind: "private" | "direct" | "tcp_lb" | "dns_lb" | "vip";
                            hostname: string | null;
                            port: number | null;
                            /** @enum {string|null} */
                            tlsMode: "passthrough" | "terminate" | null;
                            endpoint: string | null;
                            generation: number;
                            status: string;
                            /** Format: date-time */
                            verifiedAt: string | null;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            updatedAt: string;
                            warnings: string[];
                            backends: {
                                /** Format: uuid */
                                serverId: string;
                                serverName: string;
                                failureDomain: string | null;
                                host: string;
                                port: number;
                                healthPort: number | null;
                                /** @enum {string} */
                                health: "unknown" | "healthy" | "unhealthy" | "stale";
                            }[];
                            loadBalancer: {
                                mode: string;
                                modeType: string;
                                providerStatus: string | null;
                                /** Format: uuid */
                                manualConfirmedOperationId: string | null;
                                /** Format: date-time */
                                manualConfirmedAt: string | null;
                            } | null;
                        };
                        probe: {
                            /** Format: date-time */
                            checkedAt: string;
                            targetHost: string;
                            targetPort: number;
                            reachable: boolean;
                        } | null;
                    };
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    getProfile: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Current user profile */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        name: string;
                        /** Format: email */
                        email: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** @enum {string} */
                        role: "admin" | "operator" | "viewer";
                        workspaceName: string;
                        hasPassword: boolean;
                    };
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    updateProfile: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    name: string;
                    /** Format: email */
                    email: string;
                };
            };
        };
        responses: {
            /** @description Updated user profile */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        name: string;
                        /** Format: email */
                        email: string;
                        /** Format: date-time */
                        createdAt: string;
                        /** @enum {string} */
                        role: "admin" | "operator" | "viewer";
                        workspaceName: string;
                        hasPassword: boolean;
                    };
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    updateProfilePassword: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    currentPassword: string;
                    newPassword: string;
                };
            };
        };
        responses: {
            /** @description Profile password updated */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {boolean} */
                        changed: true;
                        otherSessionsRevoked: number;
                    };
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    createPlan: {
        parameters: {
            query?: never;
            header: {
                /** @description Unique per workspace and payload */
                "Idempotency-Key": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PlanIntent"];
            };
        };
        responses: {
            /** @description Plan created */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Plan"];
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    getPlan: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Immutable plan */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Plan"];
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Plan not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    applyPlan: {
        parameters: {
            query?: never;
            header: {
                /** @description Unique per workspace and payload */
                "Idempotency-Key": string;
                /** @description Quoted base generation ETag */
                "If-Match": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ApplyPlan"];
            };
        };
        responses: {
            /** @description Operation queued */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AcceptedOperation"];
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Plan not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    listOperations: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Recent operations */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        planId: string;
                        kind?: string;
                        /** @enum {string} */
                        state: "queued" | "running" | "waiting_connection" | "waiting_operator" | "succeeded" | "failed" | "canceled" | "blocked";
                        resourceKind?: string;
                        /** Format: uuid */
                        resourceId?: string;
                        resourceGeneration?: number;
                        cancelRequested?: boolean;
                        /** @enum {string} */
                        errorCode?: "E_INVALID_REQUEST" | "E_UNAUTHORIZED" | "E_FORBIDDEN" | "E_NOT_FOUND" | "E_CONFLICT" | "E_RATE_LIMIT" | "E_UNAVAILABLE" | "E_PREFLIGHT_INVALID" | "E_SSH_UNREACHABLE" | "E_SSH_HOST_KEY_UNKNOWN" | "E_SSH_HOST_KEY_CHANGED" | "E_SSH_AUTH" | "E_SSH_PERMISSION" | "E_REMOTE_UNKNOWN" | "E_PORT_CONFLICT" | "E_QUORUM_UNSAFE" | "E_ROLE_AMBIGUOUS" | "E_BACKUP_REQUIRED" | "E_STALE_PLAN" | "E_UNSUPPORTED" | "E_TLS" | "E_DRIFT";
                        errorMessage?: string;
                        /** Format: date-time */
                        createdAt?: string;
                        /** Format: date-time */
                        startedAt?: string | null;
                        /** Format: date-time */
                        finishedAt?: string | null;
                        steps: {
                            id: string;
                            /** @enum {string} */
                            state: "pending" | "running" | "succeeded" | "failed" | "skipped" | "unknown";
                            actionKind?: string;
                            attempt?: number;
                            dependsOn?: string[];
                            /** Format: uuid */
                            remoteActionId?: string | null;
                            error?: {
                                /** @enum {string} */
                                code: "E_INVALID_REQUEST" | "E_UNAUTHORIZED" | "E_FORBIDDEN" | "E_NOT_FOUND" | "E_CONFLICT" | "E_RATE_LIMIT" | "E_UNAVAILABLE" | "E_PREFLIGHT_INVALID" | "E_SSH_UNREACHABLE" | "E_SSH_HOST_KEY_UNKNOWN" | "E_SSH_HOST_KEY_CHANGED" | "E_SSH_AUTH" | "E_SSH_PERMISSION" | "E_REMOTE_UNKNOWN" | "E_PORT_CONFLICT" | "E_QUORUM_UNSAFE" | "E_ROLE_AMBIGUOUS" | "E_BACKUP_REQUIRED" | "E_STALE_PLAN" | "E_UNSUPPORTED" | "E_TLS" | "E_DRIFT";
                                message: string;
                                /** Format: uuid */
                                requestId: string;
                                details?: {
                                    field: string;
                                    code: string;
                                }[];
                            };
                        }[];
                    }[];
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    getOperation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Current operation snapshot */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Operation"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Operation not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    streamOperationEvents: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Server-sent events with Last-Event-ID replay */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/event-stream": components["schemas"]["OperationEvent"];
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Operation not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    cancelOperation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Cancellation requested */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        planId: string;
                        kind?: string;
                        /** @enum {string} */
                        state: "queued" | "running" | "waiting_connection" | "waiting_operator" | "succeeded" | "failed" | "canceled" | "blocked";
                        resourceKind?: string;
                        /** Format: uuid */
                        resourceId?: string;
                        resourceGeneration?: number;
                        cancelRequested?: boolean;
                        /** @enum {string} */
                        errorCode?: "E_INVALID_REQUEST" | "E_UNAUTHORIZED" | "E_FORBIDDEN" | "E_NOT_FOUND" | "E_CONFLICT" | "E_RATE_LIMIT" | "E_UNAVAILABLE" | "E_PREFLIGHT_INVALID" | "E_SSH_UNREACHABLE" | "E_SSH_HOST_KEY_UNKNOWN" | "E_SSH_HOST_KEY_CHANGED" | "E_SSH_AUTH" | "E_SSH_PERMISSION" | "E_REMOTE_UNKNOWN" | "E_PORT_CONFLICT" | "E_QUORUM_UNSAFE" | "E_ROLE_AMBIGUOUS" | "E_BACKUP_REQUIRED" | "E_STALE_PLAN" | "E_UNSUPPORTED" | "E_TLS" | "E_DRIFT";
                        errorMessage?: string;
                        /** Format: date-time */
                        createdAt?: string;
                        /** Format: date-time */
                        startedAt?: string | null;
                        /** Format: date-time */
                        finishedAt?: string | null;
                        steps: {
                            id: string;
                            /** @enum {string} */
                            state: "pending" | "running" | "succeeded" | "failed" | "skipped" | "unknown";
                            actionKind?: string;
                            attempt?: number;
                            dependsOn?: string[];
                            /** Format: uuid */
                            remoteActionId?: string | null;
                            error?: {
                                /** @enum {string} */
                                code: "E_INVALID_REQUEST" | "E_UNAUTHORIZED" | "E_FORBIDDEN" | "E_NOT_FOUND" | "E_CONFLICT" | "E_RATE_LIMIT" | "E_UNAVAILABLE" | "E_PREFLIGHT_INVALID" | "E_SSH_UNREACHABLE" | "E_SSH_HOST_KEY_UNKNOWN" | "E_SSH_HOST_KEY_CHANGED" | "E_SSH_AUTH" | "E_SSH_PERMISSION" | "E_REMOTE_UNKNOWN" | "E_PORT_CONFLICT" | "E_QUORUM_UNSAFE" | "E_ROLE_AMBIGUOUS" | "E_BACKUP_REQUIRED" | "E_STALE_PLAN" | "E_UNSUPPORTED" | "E_TLS" | "E_DRIFT";
                                message: string;
                                /** Format: uuid */
                                requestId: string;
                                details?: {
                                    field: string;
                                    code: string;
                                }[];
                            };
                        }[];
                    };
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    resumeOperation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Operation queued for a new attempt */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        planId: string;
                        kind?: string;
                        /** @enum {string} */
                        state: "queued" | "running" | "waiting_connection" | "waiting_operator" | "succeeded" | "failed" | "canceled" | "blocked";
                        resourceKind?: string;
                        /** Format: uuid */
                        resourceId?: string;
                        resourceGeneration?: number;
                        cancelRequested?: boolean;
                        /** @enum {string} */
                        errorCode?: "E_INVALID_REQUEST" | "E_UNAUTHORIZED" | "E_FORBIDDEN" | "E_NOT_FOUND" | "E_CONFLICT" | "E_RATE_LIMIT" | "E_UNAVAILABLE" | "E_PREFLIGHT_INVALID" | "E_SSH_UNREACHABLE" | "E_SSH_HOST_KEY_UNKNOWN" | "E_SSH_HOST_KEY_CHANGED" | "E_SSH_AUTH" | "E_SSH_PERMISSION" | "E_REMOTE_UNKNOWN" | "E_PORT_CONFLICT" | "E_QUORUM_UNSAFE" | "E_ROLE_AMBIGUOUS" | "E_BACKUP_REQUIRED" | "E_STALE_PLAN" | "E_UNSUPPORTED" | "E_TLS" | "E_DRIFT";
                        errorMessage?: string;
                        /** Format: date-time */
                        createdAt?: string;
                        /** Format: date-time */
                        startedAt?: string | null;
                        /** Format: date-time */
                        finishedAt?: string | null;
                        steps: {
                            id: string;
                            /** @enum {string} */
                            state: "pending" | "running" | "succeeded" | "failed" | "skipped" | "unknown";
                            actionKind?: string;
                            attempt?: number;
                            dependsOn?: string[];
                            /** Format: uuid */
                            remoteActionId?: string | null;
                            error?: {
                                /** @enum {string} */
                                code: "E_INVALID_REQUEST" | "E_UNAUTHORIZED" | "E_FORBIDDEN" | "E_NOT_FOUND" | "E_CONFLICT" | "E_RATE_LIMIT" | "E_UNAVAILABLE" | "E_PREFLIGHT_INVALID" | "E_SSH_UNREACHABLE" | "E_SSH_HOST_KEY_UNKNOWN" | "E_SSH_HOST_KEY_CHANGED" | "E_SSH_AUTH" | "E_SSH_PERMISSION" | "E_REMOTE_UNKNOWN" | "E_PORT_CONFLICT" | "E_QUORUM_UNSAFE" | "E_ROLE_AMBIGUOUS" | "E_BACKUP_REQUIRED" | "E_STALE_PLAN" | "E_UNSUPPORTED" | "E_TLS" | "E_DRIFT";
                                message: string;
                                /** Format: uuid */
                                requestId: string;
                                details?: {
                                    field: string;
                                    code: string;
                                }[];
                            };
                        }[];
                    };
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    listNetworks: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Workspace networks */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        name: string;
                        /** @enum {string} */
                        type: "existing" | "overlay";
                        cidr: string;
                        allowedEndpoints: string[];
                        serverCount: number;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                    }[];
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    createNetwork: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    name: string;
                    /** @enum {string} */
                    type: "existing" | "overlay";
                    cidr: string;
                    /** @default [] */
                    allowedEndpoints?: string[];
                };
            };
        };
        responses: {
            /** @description Created network */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        name: string;
                        /** @enum {string} */
                        type: "existing" | "overlay";
                        cidr: string;
                        allowedEndpoints: string[];
                        serverCount: number;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                    };
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    updateNetwork: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    name?: string;
                    /** @enum {string} */
                    type?: "existing" | "overlay";
                    allowedEndpoints?: string[];
                };
            };
        };
        responses: {
            /** @description Updated network */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        name: string;
                        /** @enum {string} */
                        type: "existing" | "overlay";
                        cidr: string;
                        allowedEndpoints: string[];
                        serverCount: number;
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                    };
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    listClusters: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description PostgreSQL HA clusters */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        name: string;
                        /** @enum {string} */
                        engine: "pg" | "redis";
                        generation: number;
                        observedGeneration: number | null;
                        status: string;
                        /** @enum {string} */
                        health: "healthy" | "degraded" | "unhealthy" | "unknown";
                        version: string | null;
                        desiredSpec: {
                            /** @enum {string} */
                            engine: "pg";
                            name: string;
                            /** @enum {string} */
                            versionRef: "catalog:postgres-18.7";
                            placement: {
                                /** Format: uuid */
                                serverId: string;
                                memberName: string;
                                pgPort: number;
                                patroniPort: number;
                            }[];
                            consensus: {
                                /** Format: uuid */
                                serverId: string;
                                name: string;
                                clientPort: number;
                                peerPort: number;
                            }[];
                            replication: {
                                /** @enum {string} */
                                mode: "asynchronous";
                                maximumLagOnFailoverBytes: number;
                            } | {
                                /** @enum {string} */
                                mode: "synchronous";
                                synchronousNodeCount: number;
                                strict: boolean;
                                maximumLagOnFailoverBytes: number;
                            };
                            fencing: {
                                /** @enum {string} */
                                watchdogMode: "off" | "auto" | "required";
                            };
                            resources: {
                                memoryLimitMiB: number;
                                cpuLimit: number;
                                diskGiB: number;
                            };
                            tls: {
                                /** @enum {boolean} */
                                enabled: true;
                            };
                            tuning?: {
                                dcs?: {
                                    ttl?: number;
                                    loop_wait?: number;
                                    retry_timeout?: number;
                                };
                                postgresql?: {
                                    parameters?: {
                                        max_connections?: number;
                                        shared_buffers?: string;
                                        work_mem?: string;
                                        maintenance_work_mem?: string;
                                        effective_cache_size?: string;
                                        max_worker_processes?: number;
                                        max_parallel_workers?: number;
                                        checkpoint_completion_target?: number;
                                        checkpoint_timeout?: string;
                                        /** @enum {string} */
                                        wal_compression?: "off" | "on";
                                        wal_keep_size?: string;
                                        log_min_duration_statement?: number;
                                        /** @enum {string} */
                                        log_statement?: "none" | "ddl" | "mod" | "all";
                                        log_connections?: boolean;
                                        log_disconnections?: boolean;
                                        log_lock_waits?: boolean;
                                        log_temp_files?: number;
                                        log_checkpoints?: boolean;
                                        autovacuum?: boolean;
                                        autovacuum_max_workers?: number;
                                        autovacuum_naptime?: string;
                                        autovacuum_vacuum_scale_factor?: number;
                                        autovacuum_analyze_scale_factor?: number;
                                        random_page_cost?: number;
                                        effective_io_concurrency?: number;
                                        default_statistics_target?: number;
                                        temp_buffers?: string;
                                        hot_standby_feedback?: boolean;
                                        statement_timeout?: string;
                                        lock_timeout?: string;
                                        idle_in_transaction_session_timeout?: string;
                                        /** @enum {string} */
                                        track_functions?: "off" | "pl" | "all";
                                    };
                                };
                            };
                            databases: {
                                name: string;
                                ownerRole: string;
                            }[];
                        } | {
                            /** @enum {string} */
                            engine: "redis";
                            name: string;
                            /** @enum {string} */
                            versionRef: "catalog:redis-8.4.10";
                            masterSet: string;
                            placement: {
                                /** Format: uuid */
                                serverId: string;
                                memberName: string;
                                dataPort: number;
                            }[];
                            consensus: {
                                /** Format: uuid */
                                serverId: string;
                                name: string;
                                sentinelPort: number;
                            }[];
                            initialPrimaryHint: string;
                            failover: {
                                /** @enum {string} */
                                engine: "sentinel";
                                quorum: number;
                            };
                            persistence: {
                                /** @enum {boolean} */
                                aof: true;
                                /** @enum {string} */
                                appendfsync: "always" | "everysec" | "no";
                                rdb: boolean;
                            } | {
                                /** @enum {boolean} */
                                aof: false;
                                /** @enum {boolean} */
                                rdb: true;
                            };
                            writeSafety: {
                                minReplicasToWrite: number;
                                minReplicasMaxLagSeconds: number;
                            };
                            resources: {
                                maxmemoryMiB: number;
                                containerMemoryMiB: number;
                            };
                            /** @enum {string} */
                            evictionPolicy: "noeviction" | "allkeys-lru" | "allkeys-lfu" | "allkeys-random" | "volatile-lru" | "volatile-lfu" | "volatile-random" | "volatile-ttl";
                            tls: {
                                /** @enum {boolean} */
                                enabled: true;
                            };
                            clientUser: string;
                            tuning?: {
                                redis?: {
                                    timeout?: number;
                                    "tcp-keepalive"?: number;
                                    hz?: number;
                                    "dynamic-hz"?: boolean;
                                    maxclients?: number;
                                    "lazyfree-lazy-eviction"?: boolean;
                                    "lazyfree-lazy-expire"?: boolean;
                                    "lazyfree-lazy-server-del"?: boolean;
                                    "lazyfree-lazy-user-del"?: boolean;
                                    "lazyfree-lazy-user-flush"?: boolean;
                                    "slowlog-log-slower-than"?: number;
                                    "slowlog-max-len"?: number;
                                    "latency-monitor-threshold"?: number;
                                    "notify-keyspace-events"?: string;
                                    activerehashing?: boolean;
                                    "maxmemory-samples"?: number;
                                    activedefrag?: boolean;
                                };
                                sentinel?: {
                                    "down-after-milliseconds"?: number;
                                    "failover-timeout"?: number;
                                    "parallel-syncs"?: number;
                                };
                            };
                        } | unknown;
                        desiredSpecHash: string | null;
                        observed: {
                            [key: string]: unknown;
                        } | null;
                        members: {
                            memberName: string;
                            /** Format: uuid */
                            serverId: string;
                            serverName: string;
                            failureDomain: string | null;
                            /** @enum {string} */
                            actualRole: "primary" | "replica" | "unknown";
                            state: string;
                            timeline: number | null;
                            lagBytes: number | null;
                            /** Format: date-time */
                            lastObservedAt: string | null;
                        }[];
                        consensus: {
                            name: string;
                            /** Format: uuid */
                            serverId: string;
                            serverName: string;
                            kind: string;
                            state: string;
                            /** Format: date-time */
                            lastObservedAt: string | null;
                        }[];
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                    }[];
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    getCluster: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Cluster detail */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        name: string;
                        /** @enum {string} */
                        engine: "pg" | "redis";
                        generation: number;
                        observedGeneration: number | null;
                        status: string;
                        /** @enum {string} */
                        health: "healthy" | "degraded" | "unhealthy" | "unknown";
                        version: string | null;
                        desiredSpec: {
                            /** @enum {string} */
                            engine: "pg";
                            name: string;
                            /** @enum {string} */
                            versionRef: "catalog:postgres-18.7";
                            placement: {
                                /** Format: uuid */
                                serverId: string;
                                memberName: string;
                                pgPort: number;
                                patroniPort: number;
                            }[];
                            consensus: {
                                /** Format: uuid */
                                serverId: string;
                                name: string;
                                clientPort: number;
                                peerPort: number;
                            }[];
                            replication: {
                                /** @enum {string} */
                                mode: "asynchronous";
                                maximumLagOnFailoverBytes: number;
                            } | {
                                /** @enum {string} */
                                mode: "synchronous";
                                synchronousNodeCount: number;
                                strict: boolean;
                                maximumLagOnFailoverBytes: number;
                            };
                            fencing: {
                                /** @enum {string} */
                                watchdogMode: "off" | "auto" | "required";
                            };
                            resources: {
                                memoryLimitMiB: number;
                                cpuLimit: number;
                                diskGiB: number;
                            };
                            tls: {
                                /** @enum {boolean} */
                                enabled: true;
                            };
                            tuning?: {
                                dcs?: {
                                    ttl?: number;
                                    loop_wait?: number;
                                    retry_timeout?: number;
                                };
                                postgresql?: {
                                    parameters?: {
                                        max_connections?: number;
                                        shared_buffers?: string;
                                        work_mem?: string;
                                        maintenance_work_mem?: string;
                                        effective_cache_size?: string;
                                        max_worker_processes?: number;
                                        max_parallel_workers?: number;
                                        checkpoint_completion_target?: number;
                                        checkpoint_timeout?: string;
                                        /** @enum {string} */
                                        wal_compression?: "off" | "on";
                                        wal_keep_size?: string;
                                        log_min_duration_statement?: number;
                                        /** @enum {string} */
                                        log_statement?: "none" | "ddl" | "mod" | "all";
                                        log_connections?: boolean;
                                        log_disconnections?: boolean;
                                        log_lock_waits?: boolean;
                                        log_temp_files?: number;
                                        log_checkpoints?: boolean;
                                        autovacuum?: boolean;
                                        autovacuum_max_workers?: number;
                                        autovacuum_naptime?: string;
                                        autovacuum_vacuum_scale_factor?: number;
                                        autovacuum_analyze_scale_factor?: number;
                                        random_page_cost?: number;
                                        effective_io_concurrency?: number;
                                        default_statistics_target?: number;
                                        temp_buffers?: string;
                                        hot_standby_feedback?: boolean;
                                        statement_timeout?: string;
                                        lock_timeout?: string;
                                        idle_in_transaction_session_timeout?: string;
                                        /** @enum {string} */
                                        track_functions?: "off" | "pl" | "all";
                                    };
                                };
                            };
                            databases: {
                                name: string;
                                ownerRole: string;
                            }[];
                        } | {
                            /** @enum {string} */
                            engine: "redis";
                            name: string;
                            /** @enum {string} */
                            versionRef: "catalog:redis-8.4.10";
                            masterSet: string;
                            placement: {
                                /** Format: uuid */
                                serverId: string;
                                memberName: string;
                                dataPort: number;
                            }[];
                            consensus: {
                                /** Format: uuid */
                                serverId: string;
                                name: string;
                                sentinelPort: number;
                            }[];
                            initialPrimaryHint: string;
                            failover: {
                                /** @enum {string} */
                                engine: "sentinel";
                                quorum: number;
                            };
                            persistence: {
                                /** @enum {boolean} */
                                aof: true;
                                /** @enum {string} */
                                appendfsync: "always" | "everysec" | "no";
                                rdb: boolean;
                            } | {
                                /** @enum {boolean} */
                                aof: false;
                                /** @enum {boolean} */
                                rdb: true;
                            };
                            writeSafety: {
                                minReplicasToWrite: number;
                                minReplicasMaxLagSeconds: number;
                            };
                            resources: {
                                maxmemoryMiB: number;
                                containerMemoryMiB: number;
                            };
                            /** @enum {string} */
                            evictionPolicy: "noeviction" | "allkeys-lru" | "allkeys-lfu" | "allkeys-random" | "volatile-lru" | "volatile-lfu" | "volatile-random" | "volatile-ttl";
                            tls: {
                                /** @enum {boolean} */
                                enabled: true;
                            };
                            clientUser: string;
                            tuning?: {
                                redis?: {
                                    timeout?: number;
                                    "tcp-keepalive"?: number;
                                    hz?: number;
                                    "dynamic-hz"?: boolean;
                                    maxclients?: number;
                                    "lazyfree-lazy-eviction"?: boolean;
                                    "lazyfree-lazy-expire"?: boolean;
                                    "lazyfree-lazy-server-del"?: boolean;
                                    "lazyfree-lazy-user-del"?: boolean;
                                    "lazyfree-lazy-user-flush"?: boolean;
                                    "slowlog-log-slower-than"?: number;
                                    "slowlog-max-len"?: number;
                                    "latency-monitor-threshold"?: number;
                                    "notify-keyspace-events"?: string;
                                    activerehashing?: boolean;
                                    "maxmemory-samples"?: number;
                                    activedefrag?: boolean;
                                };
                                sentinel?: {
                                    "down-after-milliseconds"?: number;
                                    "failover-timeout"?: number;
                                    "parallel-syncs"?: number;
                                };
                            };
                        } | unknown;
                        desiredSpecHash: string | null;
                        observed: {
                            [key: string]: unknown;
                        } | null;
                        members: {
                            memberName: string;
                            /** Format: uuid */
                            serverId: string;
                            serverName: string;
                            failureDomain: string | null;
                            /** @enum {string} */
                            actualRole: "primary" | "replica" | "unknown";
                            state: string;
                            timeline: number | null;
                            lagBytes: number | null;
                            /** Format: date-time */
                            lastObservedAt: string | null;
                        }[];
                        consensus: {
                            name: string;
                            /** Format: uuid */
                            serverId: string;
                            serverName: string;
                            kind: string;
                            state: string;
                            /** Format: date-time */
                            lastObservedAt: string | null;
                        }[];
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                    };
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Cluster not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    getClusterTopology: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Cluster topology */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Cluster not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    getBackupStorage: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Backup storage configuration */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        configured: boolean;
                        endpoint: string | null;
                        bucket: string | null;
                        region: string;
                        port: number;
                        accessKey: string | null;
                        hasSecretKey: boolean;
                        caCert: string | null;
                        /** Format: date-time */
                        updatedAt: string | null;
                    };
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    updateBackupStorage: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    endpoint: string;
                    bucket: string;
                    region: string;
                    port: number;
                    accessKey: string;
                    secretKey?: string | null;
                    caCert: string | null;
                };
            };
        };
        responses: {
            /** @description Updated backup storage configuration */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        storage: {
                            configured: boolean;
                            endpoint: string | null;
                            bucket: string | null;
                            region: string;
                            port: number;
                            accessKey: string | null;
                            hasSecretKey: boolean;
                            caCert: string | null;
                            /** Format: date-time */
                            updatedAt: string | null;
                        };
                        syncTasksQueued: number;
                    };
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    listDeployments: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Stateless deployments */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        name: string;
                        /** @enum {string} */
                        kind: "stateless";
                        /** Format: uuid */
                        serverId: string;
                        serverName: string;
                        generation: number;
                        observedGeneration: number | null;
                        /** @enum {string} */
                        status: "draft" | "provisioning" | "ready" | "degraded" | "unreachable" | "failed" | "deleting" | "deleted";
                        /** @enum {string} */
                        health: "healthy" | "degraded" | "unhealthy" | "unknown";
                        desiredSpec: {
                            /** @enum {string} */
                            kind: "stateless";
                            name: string;
                            /** Format: uuid */
                            serverId: string;
                            image: string;
                            containerPort: number;
                            publishPort: number | null;
                            /** @enum {string} */
                            bindIp: "127.0.0.1" | "0.0.0.0";
                            volume: {
                                name: string;
                                mountPath: string;
                            } | null;
                            /** @default [] */
                            env: {
                                key: string;
                                value: string;
                            }[];
                            /** @default [] */
                            secrets: {
                                key: string;
                                /** Format: uuid */
                                secretId: string;
                            }[];
                            /**
                             * @default never
                             * @enum {string}
                             */
                            pullPolicy: "never" | "missing";
                            /** @default null */
                            template: {
                                id: string;
                                version: number;
                            } | null;
                        };
                        desiredSpecHash: string;
                        configRevision: number;
                        observed: {
                            [key: string]: unknown;
                        } | null;
                        instances: string[];
                        /** @default [] */
                        volumes: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            serverId: string;
                            serverName: string;
                            name: string;
                            mountPath: string;
                            dataPath: string;
                            lifecycle: string;
                        }[];
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                    }[];
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    listDeploymentTemplates: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Versioned deployment templates */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            id: string;
                            version: number;
                            name: string;
                            tagline: string;
                            description: string;
                            /** @enum {string} */
                            category: "observability" | "database-admin" | "notifications" | "backup";
                            image: string;
                            containerPort: number;
                            defaultPublishPort: number;
                            /** @enum {string} */
                            defaultBindIp: "127.0.0.1";
                            volume: {
                                name: string;
                                mountPath: string;
                                description: string;
                            } | null;
                            env: {
                                key: string;
                                label: string;
                                description: string;
                                /** @enum {string} */
                                type: "text" | "email" | "url" | "number" | "boolean";
                                required: boolean;
                                secret: boolean;
                                generate: boolean;
                                defaultValue: string | null;
                                placeholder: string | null;
                                pattern: string | null;
                                minLength: number;
                                maxLength: number;
                            }[];
                            /** @enum {string} */
                            pullPolicy: "never" | "missing";
                            /** Format: uri */
                            docsUrl: string;
                            /** Format: uri */
                            sourceUrl: string;
                            license: string;
                            highlights: string[];
                            warnings: string[];
                            accessPath: string;
                        }[];
                    };
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    planTemplateDeployment: {
        parameters: {
            query?: never;
            header: {
                /** @description Unique per workspace and payload */
                "Idempotency-Key": string;
            };
            path: {
                templateId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DeploymentTemplatePlanRequest"];
            };
        };
        responses: {
            /** @description Plan created */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Plan"];
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    getDeployment: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Deployment */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        name: string;
                        /** @enum {string} */
                        kind: "stateless";
                        /** Format: uuid */
                        serverId: string;
                        serverName: string;
                        generation: number;
                        observedGeneration: number | null;
                        /** @enum {string} */
                        status: "draft" | "provisioning" | "ready" | "degraded" | "unreachable" | "failed" | "deleting" | "deleted";
                        /** @enum {string} */
                        health: "healthy" | "degraded" | "unhealthy" | "unknown";
                        desiredSpec: {
                            /** @enum {string} */
                            kind: "stateless";
                            name: string;
                            /** Format: uuid */
                            serverId: string;
                            image: string;
                            containerPort: number;
                            publishPort: number | null;
                            /** @enum {string} */
                            bindIp: "127.0.0.1" | "0.0.0.0";
                            volume: {
                                name: string;
                                mountPath: string;
                            } | null;
                            /** @default [] */
                            env: {
                                key: string;
                                value: string;
                            }[];
                            /** @default [] */
                            secrets: {
                                key: string;
                                /** Format: uuid */
                                secretId: string;
                            }[];
                            /**
                             * @default never
                             * @enum {string}
                             */
                            pullPolicy: "never" | "missing";
                            /** @default null */
                            template: {
                                id: string;
                                version: number;
                            } | null;
                        };
                        desiredSpecHash: string;
                        configRevision: number;
                        observed: {
                            [key: string]: unknown;
                        } | null;
                        instances: string[];
                        /** @default [] */
                        volumes: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            serverId: string;
                            serverName: string;
                            name: string;
                            mountPath: string;
                            dataPath: string;
                            lifecycle: string;
                        }[];
                        /** Format: date-time */
                        createdAt: string;
                        /** Format: date-time */
                        updatedAt: string;
                    };
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    deleteDeployment: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Deployment removed from list */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Deployment not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Deployment still retained or active */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    deploymentPreflight: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Deployment prerequisites */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        ready: boolean;
                        issues: {
                            code: string;
                            message: string;
                        }[];
                        /** Format: date-time */
                        checkedAt: string | null;
                    };
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    listDeploymentVolumePurges: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Deployment volume purge requests */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            deploymentId: string;
                            /** @enum {string} */
                            status: "queued" | "running" | "succeeded" | "failed";
                            reason: string | null;
                            volumes: {
                                /** Format: uuid */
                                serverId: string;
                                serverName: string;
                                name: string;
                                lifecycle: string;
                            }[];
                            /** Format: uuid */
                            requestedBy: string;
                            result: {
                                [key: string]: unknown;
                            } | null;
                            error: string | null;
                            /** Format: date-time */
                            startedAt: string | null;
                            /** Format: date-time */
                            finishedAt: string | null;
                            /** Format: date-time */
                            createdAt: string;
                            /** Format: date-time */
                            updatedAt: string;
                        }[];
                    };
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
    createDeploymentVolumePurge: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DeploymentVolumePurgeRequest"];
            };
        };
        responses: {
            /** @description Deployment volume purge queued */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DeploymentVolumePurge"];
                };
            };
            /** @description Malformed request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Authentication required */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Permission denied */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Conflict or idempotency key already used */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Stale generation */
            412: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Preflight rejected */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Request limit reached */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
            /** @description Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiError"];
                };
            };
        };
    };
}
