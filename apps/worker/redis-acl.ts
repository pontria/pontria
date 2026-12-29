import { createHash } from "node:crypto";

export type RedisAclPolicy = "read_only" | "read_write" | "write_only";

export const redisAclUsername = /^[a-z][a-z0-9_-]{0,31}$/;
export const redisAclKeyPattern = /^[a-z0-9:_-]{1,56}\*$/;

const denies = [
  "-flushall",
  "-flushdb",
  "-swapdb",
  "-config",
  "-shutdown",
  "-acl",
  "-debug",
  "-monitor",
  "-module",
  "-failover",
  "-replicaof",
  "-slaveof",
];

export function aclHash(password: string) {
  return createHash("sha256").update(password).digest("hex");
}

export function policyCommandArgs(policy: RedisAclPolicy) {
  const base = ["-@dangerous", ...denies];
  if (policy === "read_only")
    return ["+@read", "+@connection", "+ping", ...base];
  if (policy === "read_write")
    return [
      "+@read",
      "+@write",
      "+@connection",
      "+@keyspace",
      "+ping",
      ...base,
    ];
  return ["+@write", "+@connection", "+@keyspace", "+ping", "-@read", ...base];
}

export function aclSetUserArgs(input: {
  username: string;
  policy: RedisAclPolicy;
  keyPattern: string;
  password: string;
}) {
  return [
    "ACL",
    "SETUSER",
    input.username,
    "reset",
    "on",
    `#${aclHash(input.password)}`,
    `~${input.keyPattern}`,
    ...policyCommandArgs(input.policy),
  ];
}

export function aclFileLine(input: {
  username: string;
  policy: RedisAclPolicy;
  keyPattern: string;
  password: string;
}) {
  return `user ${input.username} on #${aclHash(input.password)} ~${input.keyPattern} ${policyCommandArgs(input.policy).join(" ")}`;
}

export function aclPolicyDescription(policy: RedisAclPolicy) {
  if (policy === "read_only") return "read-only, dangerous commands refused";
  if (policy === "read_write") return "read/write, dangerous commands refused";
  return "write-only, reads and dangerous commands refused";
}
