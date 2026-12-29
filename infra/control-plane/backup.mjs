import { constants } from "node:fs";
import { open, unlink } from "node:fs/promises";
import { backup, DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const target = process.argv[2];
if (!target || !process.env.DATABASE_URL) {
  console.error(
    "Usage: node infra/control-plane/backup.mjs /path/to/new-backup.sqlite",
  );
  process.exitCode = 1;
} else {
  const destination = await open(
    target,
    constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY,
    0o600,
  );
  let db;
  try {
    await destination.close();
    db = new DatabaseSync(fileURLToPath(process.env.DATABASE_URL), {
      readOnly: true,
    });
    await backup(db, target);
  } catch {
    await unlink(target);
    console.error("The SQLite backup could not be completed.");
    process.exitCode = 1;
  } finally {
    db?.close();
  }
}
