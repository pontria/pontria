import { readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const sourceTypes = z.enum(["coss", "particle", "shadcn", "custom"]);
const components = z.array(
  z.strictObject({
    componentId: z.string().regex(/^[a-z][a-z0-9-]*$/),
    sourceType: sourceTypes,
    url: z.url({ protocol: /^https$/ }).optional(),
    revision: z.string().min(1),
    usage: z.string().min(1),
    rationale: z.string().min(1),
    checkedAlternatives: z.array(z.url({ protocol: /^https$/ })),
    files: z.array(z.string()).min(1),
    tokens: z.array(z.string()).min(1),
  }),
);
const manifest = z.strictObject({ version: z.literal(1), components });
const root = await realpath(fileURLToPath(new URL("..", import.meta.url)));
const { components: entries } = manifest.parse(
  JSON.parse(await readFile(resolve(root, "docs/ui-registry.json"), "utf8")),
);

function isSource(
  value: string | undefined,
  source: z.infer<typeof sourceTypes>,
) {
  if (!value) return false;
  const url = new URL(value);
  switch (source) {
    case "particle":
      return (
        url.hostname === "coss.com" &&
        /^\/ui\/particles(?:\/|$)/.test(url.pathname)
      );
    case "coss":
      return (
        url.hostname === "coss.com" &&
        /^\/ui\/(?!particles(?:\/|$))/.test(url.pathname)
      );
    case "shadcn":
      return (
        url.hostname === "ui.shadcn.com" &&
        /^\/docs\/components(?:\/|$)/.test(url.pathname)
      );
    case "custom":
      return false;
  }
}

const seen = new Set<string>();
for (const entry of entries) {
  if (seen.has(entry.componentId))
    throw new Error(`Duplicate component: ${entry.componentId}`);
  seen.add(entry.componentId);
  if (entry.sourceType !== "custom" && !isSource(entry.url, entry.sourceType)) {
    throw new Error(`Invalid source for ${entry.componentId}`);
  }
  if (entry.sourceType === "shadcn" || entry.sourceType === "custom") {
    const required =
      entry.sourceType === "shadcn"
        ? (["coss", "particle"] as const)
        : (["coss", "particle", "shadcn"] as const);
    if (
      required.some(
        (source) =>
          !entry.checkedAlternatives.some((url) => isSource(url, source)),
      )
    ) {
      throw new Error(
        `Missing alternative catalog review for ${entry.componentId}`,
      );
    }
  }
  for (const file of entry.files) {
    const path = await realpath(resolve(root, file));
    const local = relative(root, path);
    if (
      isAbsolute(file) ||
      local === ".." ||
      local.startsWith("../") ||
      !(await stat(path)).isFile()
    ) {
      throw new Error(`Registry artifact must be a repository file: ${file}`);
    }
  }
}
console.log(`UI registry validated: ${entries.length} component(s)`);
