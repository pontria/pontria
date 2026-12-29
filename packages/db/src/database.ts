import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "./generated/client";

let connection: Promise<PrismaClient> | undefined;

export function database(): Promise<PrismaClient> {
  connection ??= connect().catch((error: unknown) => {
    connection = undefined;
    throw error;
  });
  return connection;
}

async function connect(): Promise<PrismaClient> {
  const url = process.env.DATABASE_URL;
  if (!url?.startsWith("file:/"))
    throw new Error("DATABASE_URL must refer to an absolute SQLite file");
  const client = new PrismaClient({
    adapter: new PrismaBetterSqlite3({ url }),
  });
  try {
    await client.$queryRaw`PRAGMA busy_timeout = 5000`;
    await client.$queryRaw`PRAGMA journal_mode = WAL`;
    return client;
  } catch (error) {
    await client.$disconnect();
    throw error;
  }
}

export { PrismaClient } from "./generated/client";
