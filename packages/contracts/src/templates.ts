import { z } from "zod";
import { hasControlCharacters } from "./deployments";
import { generation, port, resourceId } from "./resources";

export const deploymentTemplateEnvField = z.strictObject({
  key: z.string().regex(/^[A-Z][A-Z0-9_]{0,127}$/),
  label: z.string().min(1).max(120),
  description: z.string().min(1).max(400),
  type: z.enum(["text", "email", "url", "number", "boolean"]),
  required: z.boolean(),
  secret: z.boolean(),
  generate: z.boolean(),
  defaultValue: z.string().max(1024).nullable(),
  placeholder: z.string().max(200).nullable(),
  pattern: z.string().min(1).max(400).nullable(),
  minLength: z.int().nonnegative(),
  maxLength: z.int().positive(),
});

export const deploymentTemplateVolume = z.strictObject({
  name: z.string().regex(/^[a-z][a-z0-9_-]{0,62}$/),
  mountPath: z.string().regex(/^\/[a-zA-Z0-9][a-zA-Z0-9/_-]*$/),
  description: z.string().min(1).max(300),
});

export const deploymentTemplateView = z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{1,47}$/),
  version: z.int().positive(),
  name: z.string().min(1).max(80),
  tagline: z.string().min(1).max(160),
  description: z.string().min(1).max(600),
  category: z.enum([
    "observability",
    "database-admin",
    "notifications",
    "backup",
  ]),
  image: z.string().min(1).max(255),
  containerPort: port,
  defaultPublishPort: port,
  defaultBindIp: z.literal("127.0.0.1"),
  volume: deploymentTemplateVolume.nullable(),
  env: z.array(deploymentTemplateEnvField),
  pullPolicy: z.enum(["never", "missing"]),
  docsUrl: z.string().url(),
  sourceUrl: z.string().url(),
  license: z.string().min(1).max(80),
  highlights: z.array(z.string().min(1).max(160)),
  warnings: z.array(z.string().min(1).max(400)),
  accessPath: z.string().regex(/^\/[a-zA-Z0-9/_?=&.-]*$/),
});

export type DeploymentTemplate = z.infer<typeof deploymentTemplateView>;
export type DeploymentTemplateEnvField = z.infer<
  typeof deploymentTemplateEnvField
>;

export const deploymentTemplateCatalog: readonly DeploymentTemplate[] = [
  {
    id: "uptime-kuma",
    version: 1,
    name: "Uptime Kuma",
    tagline: "HTTP, TCP, and status page monitoring",
    description:
      "Monitors exposed services and databases with HTTP, TCP, DNS, or ping probes, then publishes status pages and notifications.",
    category: "observability",
    image:
      "louislam/uptime-kuma:2.5.13@sha256:d4cc60d8f4f2b103425ae4206ddbb2f2cc8f01b3280c7b9f9b4f1a5dc9eb279e",
    containerPort: 3001,
    defaultPublishPort: 3001,
    defaultBindIp: "127.0.0.1",
    volume: {
      name: "data",
      mountPath: "/app/data",
      description:
        "Stores the SQLite database, probes, notifications, and check history.",
    },
    env: [],
    pullPolicy: "missing",
    docsUrl: "https://github.com/louislam/uptime-kuma/wiki",
    sourceUrl: "https://github.com/louislam/uptime-kuma",
    license: "MIT",
    highlights: [
      "HTTP, TCP, DNS, and ping probes",
      "Public or private status pages",
      "Configurable notifications",
    ],
    warnings: [
      "The admin interface has no built-in authentication: keep the port bound to loopback and protect access with an SSH tunnel or authenticated reverse proxy.",
    ],
    accessPath: "/",
  },
  {
    id: "adminer",
    version: 1,
    name: "Adminer",
    tagline: "Lightweight web console for PostgreSQL and other databases",
    description:
      "Single-container admin interface for exploring schemas, running queries, and exporting PostgreSQL, MySQL, SQLite, or MariaDB data.",
    category: "database-admin",
    image:
      "adminer:6.3.4@sha256:fddec136d213b480afcd54831b7c52bf7a6eeb95540dc6f7690a5ac381367d4a",
    containerPort: 8080,
    defaultPublishPort: 8080,
    defaultBindIp: "127.0.0.1",
    volume: null,
    env: [],
    pullPolicy: "missing",
    docsUrl: "https://www.adminer.org/",
    sourceUrl: "https://github.com/vrana/adminer",
    license: "Apache-2.0 / GPL-2.0",
    highlights: [
      "No configuration database required",
      "Multi-engine, including PostgreSQL",
      "Stateless container",
    ],
    warnings: [
      "Adminer has no authentication of its own: never expose the port publicly without an authenticated reverse proxy or SSH tunnel.",
      "Database credentials are entered in the Adminer interface and are not stored by Pontria.",
    ],
    accessPath: "/",
  },
  {
    id: "pgadmin4",
    version: 1,
    name: "pgAdmin 4",
    tagline: "Full-featured PostgreSQL administration console",
    description:
      "Rich interface to manage PostgreSQL servers: object browser, SQL editor, backups, restores, and session monitoring.",
    category: "database-admin",
    image:
      "dpage/pgadmin4:9.20.0@sha256:be5b963a2c81bef2aef121e88d0258842b9594f096d83eb95ab6b11f071e1077",
    containerPort: 80,
    defaultPublishPort: 5050,
    defaultBindIp: "127.0.0.1",
    volume: {
      name: "data",
      mountPath: "/var/lib/pgadmin",
      description:
        "Stores pgAdmin configuration, registered servers, and sessions.",
    },
    env: [
      {
        key: "PGADMIN_DEFAULT_EMAIL",
        label: "Administrator email",
        description:
          "Sign-in address for the initial pgAdmin administrator account.",
        type: "email",
        required: true,
        secret: false,
        generate: false,
        defaultValue: "admin@example.com",
        placeholder: "ops@example.com",
        pattern: null,
        minLength: 5,
        maxLength: 254,
      },
      {
        key: "PGADMIN_DEFAULT_PASSWORD",
        label: "Administrator password",
        description:
          "Initial pgAdmin account password. It is encrypted in Pontria and never displayed again after creation.",
        type: "text",
        required: true,
        secret: true,
        generate: true,
        defaultValue: null,
        placeholder: null,
        pattern: null,
        minLength: 8,
        maxLength: 128,
      },
    ],
    pullPolicy: "missing",
    docsUrl:
      "https://www.pgadmin.org/docs/pgadmin4/latest/container_deployment.html",
    sourceUrl: "https://github.com/pgadmin-org/pgadmin4",
    license: "PostgreSQL",
    highlights: [
      "SQL editor and full object browser",
      "Persistent volume for registered servers",
      "Loopback port by default",
    ],
    warnings: [
      "Keep the administrator password you entered or generated: Pontria does not display it again after deployment.",
      "pgAdmin does not preconfigure any PostgreSQL server; add the connection from the interface using an address reachable from the host.",
    ],
    accessPath: "/",
  },
  {
    id: "pgweb",
    version: 1,
    name: "pgweb",
    tagline: "Minimalist PostgreSQL web browser",
    description:
      "Lightweight PostgreSQL client to browse tables, run SQL queries, and export results as CSV, JSON, or XML.",
    category: "database-admin",
    image:
      "sosedoff/pgweb:0.17.0@sha256:a5256d416e2e8b92d69a4459058e3eca33a9f075d8325491644411d0bc3bd70b",
    containerPort: 8081,
    defaultPublishPort: 8081,
    defaultBindIp: "127.0.0.1",
    volume: null,
    env: [
      {
        key: "PGWEB_DATABASE_URL",
        label: "PostgreSQL URL",
        description:
          "Full connection string, for example postgres://user:password@host:5432/db?sslmode=require. Stored encrypted.",
        type: "url",
        required: true,
        secret: true,
        generate: false,
        defaultValue: null,
        placeholder: "postgres://app:…@internal.db:5432/app?sslmode=require",
        pattern: "^postgres(?:ql)?://\\S+$",
        minLength: 12,
        maxLength: 512,
      },
      {
        key: "PGWEB_SESSIONS",
        label: "Multiple sessions",
        description:
          "Enables multiple simultaneous connections in pgweb (1) or a single locked session (0).",
        type: "text",
        required: false,
        secret: false,
        generate: false,
        defaultValue: "1",
        placeholder: "1",
        pattern: "^(0|1)$",
        minLength: 1,
        maxLength: 1,
      },
    ],
    pullPolicy: "missing",
    docsUrl: "https://github.com/sosedoff/pgweb/wiki",
    sourceUrl: "https://github.com/sosedoff/pgweb",
    license: "MIT",
    highlights: [
      "SQL queries and CSV/JSON/XML export",
      "Query history and bookmarks",
      "No persistent volume",
    ],
    warnings: [
      "The PostgreSQL URL contains credentials: it is encrypted in Pontria and sent to the node only to generate the local Compose file (mode 0600).",
      "pgweb has no default user account: keep the port bound to loopback and protect access with an SSH tunnel or authenticated reverse proxy.",
    ],
    accessPath: "/",
  },
  {
    id: "gotify",
    version: 1,
    name: "Gotify",
    tagline: "Push notifications and webhooks for your alerts",
    description:
      "Self-hosted notification server with REST and WebSocket APIs to receive Pontria alerts or events from your services.",
    category: "notifications",
    image:
      "gotify/server:3.2.0@sha256:0d136716127ca81f2ffd451b9aaf98c3e9e335e50c0c16d5a49180b5a40468eb",
    containerPort: 80,
    defaultPublishPort: 8082,
    defaultBindIp: "127.0.0.1",
    volume: {
      name: "data",
      mountPath: "/app/data",
      description:
        "Stores the SQLite database, applications, clients, and messages.",
    },
    env: [
      {
        key: "GOTIFY_DEFAULTUSER_NAME",
        label: "Administrator user",
        description:
          "Name of the administrator account created on first start.",
        type: "text",
        required: false,
        secret: false,
        generate: false,
        defaultValue: "admin",
        placeholder: "admin",
        pattern: "^[a-zA-Z0-9._-]{1,64}$",
        minLength: 1,
        maxLength: 64,
      },
      {
        key: "GOTIFY_DEFAULTUSER_PASS",
        label: "Administrator password",
        description:
          "Initial administrator account password. It is encrypted in Pontria and never displayed again after creation.",
        type: "text",
        required: true,
        secret: true,
        generate: true,
        defaultValue: null,
        placeholder: null,
        pattern: null,
        minLength: 8,
        maxLength: 128,
      },
      {
        key: "GOTIFY_REGISTRATION",
        label: "Open registrations",
        description:
          "Allows free account creation from the interface. Disabled by default.",
        type: "boolean",
        required: false,
        secret: false,
        generate: false,
        defaultValue: "false",
        placeholder: null,
        pattern: "^(true|false)$",
        minLength: 4,
        maxLength: 5,
      },
    ],
    pullPolicy: "missing",
    docsUrl: "https://gotify.net/docs/config",
    sourceUrl: "https://github.com/gotify/server",
    license: "MIT",
    highlights: [
      "REST API, WebSocket, and mobile apps",
      "Administrator account initialized by environment variables",
      "Persistent volume for messages",
    ],
    warnings: [
      "Keep the administrator password you entered or generated: Pontria does not display it again after deployment.",
      "To send notifications from outside, publish the API behind a TLS reverse proxy or VPN rather than on the default port.",
    ],
    accessPath: "/",
  },
  {
    id: "databasus",
    version: 1,
    name: "Databasus",
    tagline: "PostgreSQL, MySQL, and MongoDB backups with a web interface",
    description:
      "Logical, physical, and WAL backups with scheduling, encryption, S3/FTP/SFTP storage, real restore verification, and notifications.",
    category: "backup",
    image:
      "databasus/databasus:v3.87.0@sha256:ac740ee7e6b90fa9c7237037132ed70c90b354a0291990027b8280ae00fce0e9",
    containerPort: 4005,
    defaultPublishPort: 4005,
    defaultBindIp: "127.0.0.1",
    volume: {
      name: "data",
      mountPath: "/databasus-data",
      description:
        "Stores the internal Databasus database, master key, and backup configuration.",
    },
    env: [],
    pullPolicy: "missing",
    docsUrl: "https://databasus.com/installation",
    sourceUrl: "https://github.com/databasus/databasus",
    license: "Apache-2.0",
    highlights: [
      "PostgreSQL, MySQL, MariaDB, MongoDB, and SQLite",
      "Backup verification through real restores",
      "Local storage, S3, FTP/SFTP, and notifications",
    ],
    warnings: [
      "Create the first administrator account immediately after startup: the first registered user administers the instance.",
      "Download and keep the Databasus master key off the server: without it, encrypted backups cannot be recovered.",
      "The container bundles PostgreSQL and verification binaries: plan enough disk space for the volume.",
    ],
    accessPath: "/",
  },
];

export function deploymentTemplateById(
  id: string,
): DeploymentTemplate | undefined {
  return deploymentTemplateCatalog.find((template) => template.id === id);
}

export const deploymentTemplatePlanRequest = z.strictObject({
  resourceId,
  baseGeneration: generation,
  name: z.string().regex(/^[a-z][a-z0-9_-]{0,62}$/),
  serverId: resourceId,
  publishPort: port.nullable(),
  bindIp: z.enum(["127.0.0.1", "0.0.0.0"]),
  env: z
    .record(z.string().regex(/^[A-Z][A-Z0-9_]{0,127}$/), z.string().max(4096))
    .default({}),
  secrets: z
    .record(z.string().regex(/^[A-Z][A-Z0-9_]{0,127}$/), z.string().max(4096))
    .default({}),
});

export type DeploymentTemplatePlanRequest = z.infer<
  typeof deploymentTemplatePlanRequest
>;

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateFieldValue(
  field: DeploymentTemplateEnvField,
  raw: string,
): string | null {
  if (hasControlCharacters(raw))
    return `${field.label} contains forbidden control characters.`;
  const value = raw.trim();
  if (value.length < field.minLength)
    return `${field.label} must contain at least ${field.minLength} characters.`;
  if (value.length > field.maxLength)
    return `${field.label} exceeds ${field.maxLength} characters.`;
  if (field.pattern) {
    let pattern: RegExp;
    try {
      pattern = new RegExp(field.pattern);
    } catch {
      return `${field.label} uses an invalid template validation.`;
    }
    if (!pattern.test(value))
      return `${field.label} does not match the expected format.`;
  }
  if (field.type === "email" && !emailPattern.test(value))
    return `${field.label} must be a valid email address.`;
  if (field.type === "url") {
    try {
      new URL(value);
    } catch {
      return `${field.label} must be a valid URL.`;
    }
  }
  if (field.type === "number" && !/^-?\d+$/.test(value))
    return `${field.label} must be an integer.`;
  if (field.type === "boolean" && !/^(true|false)$/.test(value))
    return `${field.label} must be true or false.`;
  return null;
}

export type ResolvedTemplateInput =
  | { ok: false; message: string }
  | {
      ok: true;
      env: { key: string; value: string }[];
      newSecrets: { key: string; value: string }[];
      keptSecrets: { key: string; secretId: string }[];
    };

export function resolveDeploymentTemplateInput(
  template: DeploymentTemplate,
  input: {
    env: Record<string, string>;
    secrets: Record<string, string>;
  },
  existingSecrets: { key: string; secretId: string }[] = [],
): ResolvedTemplateInput {
  const secretFields = new Set(
    template.env.filter((field) => field.secret).map((field) => field.key),
  );
  const plainFields = new Set(
    template.env.filter((field) => !field.secret).map((field) => field.key),
  );
  for (const key of Object.keys(input.env)) {
    if (!plainFields.has(key))
      return {
        ok: false,
        message: `Variable ${key} is not declared by this template.`,
      };
  }
  for (const key of Object.keys(input.secrets)) {
    if (!secretFields.has(key))
      return {
        ok: false,
        message: `Secret ${key} is not declared by this template.`,
      };
  }
  const existing = new Map(
    existingSecrets.map((entry) => [entry.key, entry.secretId]),
  );
  const env: { key: string; value: string }[] = [];
  const newSecrets: { key: string; value: string }[] = [];
  const keptSecrets: { key: string; secretId: string }[] = [];
  for (const field of template.env) {
    if (field.secret) {
      const provided = input.secrets[field.key] ?? "";
      if (provided === "") {
        const previous = existing.get(field.key);
        if (!previous)
          return {
            ok: false,
            message: `Enter the secret ${field.label}.`,
          };
        keptSecrets.push({ key: field.key, secretId: previous });
        continue;
      }
      const problem = validateFieldValue(field, provided);
      if (problem) return { ok: false, message: problem };
      newSecrets.push({
        key: field.key,
        value: field.type === "url" ? provided.trim() : provided,
      });
      continue;
    }
    const raw = input.env[field.key];
    const value = raw === undefined ? (field.defaultValue ?? "") : raw;
    if (value.trim() === "") {
      if (field.required)
        return {
          ok: false,
          message: `Enter the field ${field.label}.`,
        };
      continue;
    }
    const problem = validateFieldValue(field, value);
    if (problem) return { ok: false, message: problem };
    env.push({ key: field.key, value: value.trim() });
  }
  return { ok: true, env, newSecrets, keptSecrets };
}
