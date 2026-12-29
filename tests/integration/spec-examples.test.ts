import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import {
  accessExamples,
  accessScaleExample,
  exposureExamples,
  inventoryExample,
  postgresExample,
  redisExamples,
} from "../../packages/contracts/src/index.js";

const labFixtures = new URL("./fixtures/", import.meta.url);

function example(name: string): unknown {
  return parse(readFileSync(new URL(name, labFixtures), "utf8"));
}

const fixtures = [
  ["server-inventory.yaml", inventoryExample],
  ["shared-pg.yaml", postgresExample],
  ["dedicated-redis.yaml", redisExamples],
  ["access-points.yaml", accessExamples],
  ["exposures.yaml", exposureExamples],
  ["access-scale-plan.json", accessScaleExample],
] as const;

describe("versioned lab fixtures", () => {
  it.each(fixtures)("validates %s", (name, schema) => {
    expect(() => schema.parse(example(name))).not.toThrow();
  });

  it("rejects PostgreSQL without three data hosts or with a local port collision", () => {
    const cluster = postgresExample.parse(example("shared-pg.yaml"));
    const [member, , third] = cluster.spec.members;
    expect(member).toBeDefined();
    expect(third).toBeDefined();
    cluster.spec.members = cluster.spec.members.slice(0, 2);
    expect(postgresExample.safeParse(cluster).success).toBe(false);
    if (!member || !third) throw new Error("Incomplete PostgreSQL example");
    cluster.spec.members.push(third);
    member.patroniPort = member.pgPort;
    expect(postgresExample.safeParse(cluster).success).toBe(false);
  });

  it("rejects Redis with an impossible quorum or inline credentials", () => {
    const clusters = redisExamples.parse(example("dedicated-redis.yaml"));
    const first = clusters.items[0];
    if (!first) throw new Error("Incomplete Redis example");
    first.spec.failover.quorum = first.spec.members.length + 1;
    expect(redisExamples.safeParse(clusters).success).toBe(false);
    first.spec.failover.quorum = 2;
    first.spec.clientAclRef = "inline credential is not a reference";
    expect(redisExamples.safeParse(clusters).success).toBe(false);
  });

  it("rejects PgBouncer with an upstream strategy based on a fixed primary", () => {
    const points = accessExamples.parse(example("access-points.yaml"));
    const pool = points.items.find((entry) => entry.spec.kind === "pgbouncer");
    if (pool?.spec.kind !== "pgbouncer")
      throw new Error("Incomplete access example");
    pool.spec.upstreamStrategy = "fixed-primary:pg-a";
    expect(accessExamples.safeParse(points).success).toBe(false);
  });
});
