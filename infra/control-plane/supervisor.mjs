import { spawn } from "node:child_process";

const common = { stdio: "inherit" };
const children = [
  spawn("node", ["--import", "tsx", "apps/worker/main.ts"], common),
  spawn(
    "node",
    [
      "apps/web/node_modules/next/dist/bin/next",
      "start",
      "apps/web",
      "--hostname",
      "0.0.0.0",
      "--port",
      process.env.PORT ?? "3000",
    ],
    common,
  ),
];
const remaining = new Set(children);
let stopping = false;

function shutdown(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of remaining) child.kill("SIGTERM");
  setTimeout(() => {
    for (const child of remaining) child.kill("SIGKILL");
  }, 7000).unref();
}
for (const child of children) {
  child.on("error", () => shutdown(1));
  child.on("exit", () => {
    remaining.delete(child);
    shutdown(1);
  });
}
process.on("SIGTERM", () => shutdown(0));
process.on("SIGINT", () => shutdown(0));
