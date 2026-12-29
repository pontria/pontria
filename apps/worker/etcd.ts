import { type ClusterNode, type ClusterPki, httpsJson } from "./patroni";

export type EtcdMember = {
  id: string;
  name: string;
  peerUrls: string[];
  clientUrls: string[];
  isLearner: boolean;
};

type RawMember = {
  ID?: string | number;
  name?: string;
  peerURLs?: string[];
  clientURLs?: string[];
  isLearner?: boolean;
};

type RawResponse = {
  members?: RawMember[];
  member?: RawMember;
  error?: string;
  message?: string;
};

function parseMember(raw: RawMember): EtcdMember {
  if (
    raw.ID === undefined ||
    raw.ID === null ||
    !/^[0-9]+$/.test(String(raw.ID))
  )
    throw new Error("Invalid etcd membership response.");
  return {
    id: String(raw.ID),
    name: typeof raw.name === "string" ? raw.name : "",
    peerUrls: Array.isArray(raw.peerURLs)
      ? raw.peerURLs.filter(
          (value): value is string => typeof value === "string",
        )
      : [],
    clientUrls: Array.isArray(raw.clientURLs)
      ? raw.clientURLs.filter(
          (value): value is string => typeof value === "string",
        )
      : [],
    isLearner: raw.isLearner === true,
  };
}

async function etcdRequest(
  node: ClusterNode,
  pki: ClusterPki,
  path: string,
  body: Record<string, unknown>,
): Promise<RawResponse> {
  if (!node.etcdName || !node.etcdClientPort)
    throw new Error("Target etcd node missing.");
  const nodePki = pki.nodes[node.serverId];
  if (!nodePki) throw new Error("Missing etcd node certificate.");
  const response = await httpsJson({
    host: node.address,
    port: node.etcdClientPort,
    method: "POST",
    path,
    ca: pki.caCert,
    cert: nodePki.cert,
    key: nodePki.key,
    body,
    timeoutMs: 15_000,
  });
  let parsed: RawResponse | null = null;
  try {
    parsed = JSON.parse(response.body) as RawResponse;
  } catch {
    parsed = null;
  }
  if (response.status !== 200 || !parsed)
    throw new Error(
      `etcd rejected the membership operation (${response.status}).`,
    );
  if (parsed.error || parsed.message)
    throw new Error(
      `etcd: ${(parsed.message ?? parsed.error ?? "unknown error").slice(0, 160)}`,
    );
  return parsed;
}

export async function listEtcdMembers(
  node: ClusterNode,
  pki: ClusterPki,
): Promise<EtcdMember[]> {
  const response = await etcdRequest(node, pki, "/v3/cluster/member/list", {
    linearizable: true,
  });
  if (!Array.isArray(response.members))
    throw new Error("Missing etcd member list.");
  return response.members.map(parseMember);
}

export async function removeEtcdMember(
  node: ClusterNode,
  pki: ClusterPki,
  id: string,
): Promise<EtcdMember[]> {
  const response = await etcdRequest(node, pki, "/v3/cluster/member/remove", {
    ID: id,
  });
  if (!Array.isArray(response.members))
    throw new Error("Incomplete etcd response after removal.");
  return response.members.map(parseMember);
}

export async function addEtcdLearner(
  node: ClusterNode,
  pki: ClusterPki,
  peerUrls: string[],
): Promise<{ member: EtcdMember; members: EtcdMember[] }> {
  const response = await etcdRequest(node, pki, "/v3/cluster/member/add", {
    peerURLs: peerUrls,
    isLearner: true,
  });
  if (!response.member || !Array.isArray(response.members))
    throw new Error("Incomplete etcd response after adding learner.");
  return {
    member: parseMember(response.member),
    members: response.members.map(parseMember),
  };
}

export async function promoteEtcdMember(
  node: ClusterNode,
  pki: ClusterPki,
  id: string,
): Promise<EtcdMember[]> {
  const response = await etcdRequest(node, pki, "/v3/cluster/member/promote", {
    ID: id,
  });
  if (!Array.isArray(response.members))
    throw new Error("Incomplete etcd response after promotion.");
  return response.members.map(parseMember);
}
