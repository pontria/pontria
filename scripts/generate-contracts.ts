import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import openapiTS, { astToString } from "openapi-typescript";
import { createOpenApiDocument } from "../packages/contracts/src/openapi.js";

const document = `${JSON.stringify(createOpenApiDocument(), null, 2)}\n`;
const definitions = astToString(await openapiTS(document));
const generated = [
  ["../packages/contracts/generated/openapi.json", document],
  ["../packages/contracts/src/generated/api.ts", definitions],
] as const;

for (const [target, content] of generated) {
  const filename = fileURLToPath(new URL(target, import.meta.url));
  if (process.argv.includes("--check")) {
    if ((await readFile(filename, "utf8")) !== content) {
      console.error(
        `Contract out of date: ${target}. Run pnpm generate:contracts.`,
      );
      process.exitCode = 1;
    }
  } else {
    await mkdir(dirname(filename), { recursive: true });
    await writeFile(filename, content);
  }
}
