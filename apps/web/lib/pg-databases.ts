import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";

const identifierPattern = /^[a-z_][a-z0-9_]{0,62}$/;
const reservedDatabases = new Set([
  "postgres",
  "template0",
  "template1",
  "pgbouncer",
  "ha_health",
]);
const reservedRoles = new Set(["postgres", "replicator", "ha_health"]);

export function safeIdentifier(value: string) {
  if (!identifierPattern.test(value) || value.length > 63)
    throw new Error("Invalid SQL identifier");
  return value;
}

export function quoteIdentifier(value: string) {
  return `"${safeIdentifier(value).replaceAll('"', '""')}"`;
}

export function quoteLiteral(value: string) {
  if (value.includes("\u0000")) throw new Error("Invalid SQL literal");
  return `'${value.replaceAll("'", "''")}'`;
}

export function validateDatabaseSpec(
  databases: { name: string; ownerRole: string }[],
) {
  const names = new Set<string>();
  const roles = new Set<string>();
  for (const database of databases) {
    safeIdentifier(database.name);
    safeIdentifier(database.ownerRole);
    if (reservedDatabases.has(database.name))
      throw new Error("Reserved database name");
    if (reservedRoles.has(database.ownerRole)) throw new Error("Reserved role");
    if (names.has(database.name) || roles.has(database.ownerRole))
      throw new Error("Duplicate database or role");
    names.add(database.name);
    roles.add(database.ownerRole);
  }
  return databases;
}

/** Generate a PostgreSQL-compatible SCRAM-SHA-256 verifier from a password. */
export function scramVerifier(password: string, iterations = 4096) {
  const salt = randomBytes(16);
  const salted = pbkdf2Sync(password, salt, iterations, 32, "sha256");
  const clientKey = createHmac("sha256", salted).update("Client Key").digest();
  const storedKey = createHash("sha256").update(clientKey).digest();
  const serverKey = createHmac("sha256", salted).update("Server Key").digest();
  return `SCRAM-SHA-256$${iterations}:${salt.toString("base64")}$${storedKey.toString("base64")}:${serverKey.toString("base64")}`;
}

export type DatabaseCredentials = {
  name: string;
  ownerRole: string;
  password: string;
  scram?: string | undefined;
};

export type HealthCredentials = {
  database: string;
  role: string;
  password: string;
  scram?: string | undefined;
};

/**
 * Generate idempotent provisioning SQL. Only validated identifiers and literals
 * reach PostgreSQL; the worker transmits this through psql stdin.
 */
export function buildDatabaseProvisioningSql(input: {
  databases: DatabaseCredentials[];
  health: HealthCredentials;
}) {
  validateDatabaseSpec(input.databases);
  const lines: string[] = [];
  const roles = new Map<
    string,
    { password: string; scram?: string | undefined }
  >();
  for (const database of input.databases)
    roles.set(database.ownerRole, {
      password: database.password,
      scram: database.scram,
    });
  roles.set(input.health.role, {
    password: input.health.password,
    scram: input.health.scram,
  });
  for (const [role, credential] of roles) {
    const secret = quoteLiteral(
      credential.scram?.startsWith("SCRAM-SHA-256$")
        ? credential.scram
        : credential.password,
    );
    lines.push(
      `SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', ${quoteLiteral(role)}, ${secret}) WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = ${quoteLiteral(role)})\n\\gexec`,
      `SELECT format('ALTER ROLE %I LOGIN PASSWORD %L', ${quoteLiteral(role)}, ${secret})\n\\gexec`,
    );
  }
  const databases = [
    ...input.databases,
    {
      name: input.health.database,
      ownerRole: input.health.role,
    },
  ];
  for (const database of databases) {
    const name = quoteLiteral(database.name);
    const owner = quoteLiteral(database.ownerRole);
    lines.push(
      `SELECT format('CREATE DATABASE %I OWNER %I', ${name}, ${owner}) WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = ${name})\n\\gexec`,
      `SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', ${name})\n\\gexec`,
      `SELECT format('GRANT CONNECT ON DATABASE %I TO %I', ${name}, ${owner})\n\\gexec`,
    );
  }
  return `${lines.join("\n")}\n`;
}

export function databaseNameSql() {
  return quoteIdentifier("pg_database");
}

export function validateMigrationSql(sql: string) {
  if (sql.length > 65_536) throw new Error("SQL migration too large");
  if (sql.includes("\\") || /^\s*\\/m.test(sql) || sql.includes("\u0000"))
    throw new Error("Forbidden psql commands or characters");
  const prohibited =
    /\b(COPY|PROGRAM|DO|LANGUAGE|FUNCTION|PROCEDURE|SECURITY\s+DEFINER|DBLINK|LO_IMPORT|LO_EXPORT|PG_READ_FILE|PG_WRITE_FILE|PG_EXECUTE_SERVER_PROGRAM|CREATE\s+ROLE|ALTER\s+ROLE|DROP\s+ROLE|DROP\s+DATABASE|DROP\s+TABLE|TRUNCATE|GRANT|REVOKE|SET\s+ROLE|RESET\s+ROLE|VACUUM|CLUSTER|REINDEX|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|PREPARE|EXECUTE|NOTIFY|LISTEN|UNLISTEN|DISCARD|LOAD|CHECKPOINT|ALTER\s+SYSTEM)\b/i;
  if (prohibited.test(sql))
    throw new Error("Forbidden SQL statement in a migration");
  const allowed =
    /^(CREATE\s+(TABLE|UNIQUE\s+INDEX|INDEX|VIEW|SEQUENCE|SCHEMA)|ALTER\s+TABLE|INSERT\s+INTO|UPDATE\s+[a-z_]|DELETE\s+FROM|CREATE\s+OR\s+REPLACE\s+VIEW)\b/i;
  const statements = sql
    .split(";")
    .map((statement) => statement.trim())
    .filter(Boolean);
  if (statements.length === 0) throw new Error("SQL migration is empty");
  for (const statement of statements) {
    if (!allowed.test(statement))
      throw new Error("Forbidden SQL statement type");
    if (statement.includes("--") || statement.includes("/*"))
      throw new Error("SQL comments are not allowed");
  }
  return `${statements.join(";\n")};`;
}
