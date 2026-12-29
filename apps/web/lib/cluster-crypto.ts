import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { isIP } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { secretRecord } from "@ha-manager/db";
import { scramVerifier } from "./pg-databases";

export type ClusterPki = {
  caCert: string;
  caKey?: string;
  nodes: Record<string, { cert: string; key: string }>;
};

export type BackupKeyHistoryEntry = {
  keyId: string;
  cipherPass: string;
  repoPath: string;
  retiredAt: string;
};

export type ClusterCredentials = {
  superuserPassword: string;
  replicationPassword: string;
  restApiPassword: string;
  restApiPasswordPrevious?: string;
  backupCipherPass: string;
  backupKeyId?: string;
  backupKeyHistory?: BackupKeyHistoryEntry[];
  databases: {
    name: string;
    ownerRole: string;
    password: string;
    scram?: string;
  }[];
  health: {
    database: string;
    role: string;
    password: string;
    scram?: string;
  };
};

export type RedisClusterCredentials = {
  adminPassword: string;
  replicaPassword: string;
  sentinelPassword: string;
  sentinelNodePassword: string;
  clientUser: string;
  clientPassword: string;
};

type NodeIdentity = {
  serverId: string;
  hostnames: string[];
  addresses: string[];
};

const opensslEnv = {
  PATH: "/usr/bin:/bin:/usr/local/bin",
  LC_ALL: "C",
  NODE_ENV: "production" as const,
};

function openssl(args: string[], cwd: string) {
  try {
    execFileSync("openssl", args, {
      cwd,
      env: opensslEnv,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch {
    throw new Error("Failed to generate the cluster TLS certificates.");
  }
}

export function generateClusterPki(
  workspaceId: string,
  clusterName: string,
  nodes: NodeIdentity[],
): { secret: ReturnType<typeof secretRecord>; pki: ClusterPki } {
  const directory = mkdtempSync(
    join(existsSync("/dev/shm") ? "/dev/shm" : tmpdir(), "ha-pki-"),
  );
  try {
    openssl(
      ["ecparam", "-name", "prime256v1", "-genkey", "-noout", "-out", "ca.key"],
      directory,
    );
    openssl(
      [
        "req",
        "-x509",
        "-new",
        "-key",
        "ca.key",
        "-sha256",
        "-days",
        "30",
        "-subj",
        `/CN=HA Manager ${clusterName} CA`,
        "-addext",
        "basicConstraints=critical,CA:TRUE",
        "-addext",
        "keyUsage=critical,keyCertSign,cRLSign",
        "-addext",
        "subjectKeyIdentifier=hash",
        "-out",
        "ca.crt",
      ],
      directory,
    );
    const nodesPki: ClusterPki["nodes"] = {};
    for (const node of nodes) {
      const keyName = `${node.serverId}.key`;
      const csrName = `${node.serverId}.csr`;
      const certName = `${node.serverId}.crt`;
      const extName = `${node.serverId}.ext`;
      openssl(
        [
          "ecparam",
          "-name",
          "prime256v1",
          "-genkey",
          "-noout",
          "-out",
          keyName,
        ],
        directory,
      );
      const dnsNames = [
        ...new Set(node.hostnames.filter((name) => isIP(name) === 0)),
      ];
      const ips = [
        ...new Set([
          ...node.hostnames.filter((name) => isIP(name) !== 0),
          ...node.addresses.filter((address) => isIP(address) !== 0),
        ]),
      ];
      const subject = dnsNames[0] ?? ips[0] ?? "node";
      openssl(
        [
          "req",
          "-new",
          "-key",
          keyName,
          "-subj",
          `/CN=${subject}`,
          "-out",
          csrName,
        ],
        directory,
      );
      const san = [
        ...dnsNames.map((name) => `DNS:${name}`),
        ...ips.map((address) => `IP:${address}`),
      ];
      writeFileSync(
        join(directory, extName),
        [
          "basicConstraints=critical,CA:FALSE",
          "keyUsage=critical,digitalSignature,keyEncipherment",
          "extendedKeyUsage=serverAuth,clientAuth",
          "subjectKeyIdentifier=hash",
          "authorityKeyIdentifier=keyid,issuer",
          `subjectAltName=${san.join(",")}`,
          "",
        ].join("\n"),
        { mode: 0o600 },
      );
      openssl(
        [
          "x509",
          "-req",
          "-in",
          csrName,
          "-CA",
          "ca.crt",
          "-CAkey",
          "ca.key",
          "-CAcreateserial",
          "-days",
          "30",
          "-sha256",
          "-extfile",
          extName,
          "-out",
          certName,
        ],
        directory,
      );
      nodesPki[node.serverId] = {
        cert: readFileSync(join(directory, certName), "utf8"),
        key: readFileSync(join(directory, keyName), "utf8"),
      };
    }
    const pki: ClusterPki = {
      caCert: readFileSync(join(directory, "ca.crt"), "utf8"),
      caKey: readFileSync(join(directory, "ca.key"), "utf8"),
      nodes: nodesPki,
    };
    const payload = Buffer.from(JSON.stringify(pki), "utf8");
    const secret = secretRecord(workspaceId, "cluster-pki", payload);
    payload.fill(0);
    return { secret, pki };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

export function generateClusterCredentials(
  workspaceId: string,
  databases: { name: string; ownerRole: string }[],
): {
  secret: ReturnType<typeof secretRecord>;
  credentials: ClusterCredentials;
} {
  const credentials: ClusterCredentials = {
    superuserPassword: randomBytes(32).toString("base64url"),
    replicationPassword: randomBytes(32).toString("base64url"),
    restApiPassword: randomBytes(32).toString("base64url"),
    backupCipherPass: randomBytes(32).toString("base64url"),
    databases: databases.map((database) => {
      const password = randomBytes(32).toString("base64url");
      return {
        ...database,
        password,
        scram: scramVerifier(password),
      };
    }),
    health: (() => {
      const password = randomBytes(32).toString("base64url");
      return {
        database: "ha_health",
        role: "ha_health",
        password,
        scram: scramVerifier(password),
      };
    })(),
  };
  const payload = Buffer.from(JSON.stringify(credentials), "utf8");
  const secret = secretRecord(workspaceId, "cluster-credentials", payload);
  payload.fill(0);
  return { secret, credentials };
}

export function generateRedisCredentials(
  workspaceId: string,
  clientUser: string,
): {
  secret: ReturnType<typeof secretRecord>;
  credentials: RedisClusterCredentials;
} {
  const credentials: RedisClusterCredentials = {
    adminPassword: randomBytes(32).toString("base64url"),
    replicaPassword: randomBytes(32).toString("base64url"),
    sentinelPassword: randomBytes(32).toString("base64url"),
    sentinelNodePassword: randomBytes(32).toString("base64url"),
    clientUser,
    clientPassword: randomBytes(32).toString("base64url"),
  };
  const payload = Buffer.from(JSON.stringify(credentials), "utf8");
  const secret = secretRecord(workspaceId, "cluster-credentials", payload);
  payload.fill(0);
  return { secret, credentials };
}

export function extendClusterPki(
  workspaceId: string,
  existing: ClusterPki,
  nodes: NodeIdentity[],
): { secret: ReturnType<typeof secretRecord>; pki: ClusterPki } {
  if (!existing.caKey)
    throw new Error(
      "CA key missing from PKI secret; PKI rotation/renewal required.",
    );
  const directory = mkdtempSync(
    join(existsSync("/dev/shm") ? "/dev/shm" : tmpdir(), "ha-pki-ext-"),
  );
  try {
    writeFileSync(join(directory, "ca.crt"), existing.caCert, { mode: 0o600 });
    writeFileSync(join(directory, "ca.key"), existing.caKey, { mode: 0o600 });
    const nodesPki: ClusterPki["nodes"] = { ...existing.nodes };
    for (const node of nodes) {
      if (nodesPki[node.serverId]) continue;
      const keyName = `${node.serverId}.key`;
      const csrName = `${node.serverId}.csr`;
      const certName = `${node.serverId}.crt`;
      const extName = `${node.serverId}.ext`;
      openssl(
        [
          "ecparam",
          "-name",
          "prime256v1",
          "-genkey",
          "-noout",
          "-out",
          keyName,
        ],
        directory,
      );
      const dnsNames = [
        ...new Set(node.hostnames.filter((name) => isIP(name) === 0)),
      ];
      const ips = [
        ...new Set([
          ...node.hostnames.filter((name) => isIP(name) !== 0),
          ...node.addresses.filter((address) => isIP(address) !== 0),
        ]),
      ];
      const subject = dnsNames[0] ?? ips[0] ?? "node";
      openssl(
        [
          "req",
          "-new",
          "-key",
          keyName,
          "-subj",
          `/CN=${subject}`,
          "-out",
          csrName,
        ],
        directory,
      );
      const san = [
        ...dnsNames.map((name) => `DNS:${name}`),
        ...ips.map((address) => `IP:${address}`),
      ];
      writeFileSync(
        join(directory, extName),
        [
          "basicConstraints=critical,CA:FALSE",
          "keyUsage=critical,digitalSignature,keyEncipherment",
          "extendedKeyUsage=serverAuth,clientAuth",
          `subjectAltName=${san.join(",")}`,
          "",
        ].join("\n"),
        { mode: 0o600 },
      );
      openssl(
        [
          "x509",
          "-req",
          "-in",
          csrName,
          "-CA",
          "ca.crt",
          "-CAkey",
          "ca.key",
          "-CAcreateserial",
          "-days",
          "30",
          "-sha256",
          "-extfile",
          extName,
          "-out",
          certName,
        ],
        directory,
      );
      nodesPki[node.serverId] = {
        cert: readFileSync(join(directory, certName), "utf8"),
        key: readFileSync(join(directory, keyName), "utf8"),
      };
      rmSync(join(directory, `${node.serverId}.key`), { force: true });
    }
    const pki: ClusterPki = {
      caCert: existing.caCert,
      caKey: existing.caKey,
      nodes: nodesPki,
    };
    const payload = Buffer.from(JSON.stringify(pki), "utf8");
    const secret = secretRecord(workspaceId, "cluster-pki", payload);
    payload.fill(0);
    return { secret, pki };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
