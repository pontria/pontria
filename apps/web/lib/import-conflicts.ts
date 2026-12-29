export type ImportWorkspaceResources = {
  clusters: { id: string; engine: string }[];
  accessPoints: { id: string }[];
  services: { id: string }[];
  volumes: { name: string; lifecycle: string }[];
};

export function managedImportMatchers(resources: ImportWorkspaceResources) {
  const containerPrefixes = new Set<string>();
  const containerNames = new Set<string>();
  const volumePrefixes = new Set<string>();
  const volumeNames = new Set<string>();
  for (const cluster of resources.clusters) {
    const prefix = `${cluster.engine === "redis" ? "ha-rd" : "ha-pg"}-${cluster.id.replaceAll("-", "").slice(0, 12)}-`;
    containerPrefixes.add(prefix);
    volumePrefixes.add(prefix);
  }
  for (const point of resources.accessPoints) {
    const full = point.id.replaceAll("-", "");
    containerPrefixes.add(`ha-ap-${full}-`);
  }
  for (const service of resources.services) {
    const short = service.id.replaceAll("-", "").slice(0, 12);
    containerNames.add(`ha-svc-${short}`);
    containerPrefixes.add(`ha-svc-${short}-`);
    volumePrefixes.add(`ha-${short}-`);
  }
  for (const volume of resources.volumes) {
    if (volume.lifecycle !== "deleted") volumeNames.add(volume.name);
  }
  return {
    isManagedContainer(name: string) {
      return (
        containerNames.has(name) ||
        [...containerPrefixes].some((prefix) => name.startsWith(prefix))
      );
    },
    isWorkspaceVolume(name: string) {
      return volumeNames.has(name);
    },
    isManagedVolume(name: string) {
      return (
        volumeNames.has(name) ||
        [...volumePrefixes].some((prefix) => name.startsWith(prefix))
      );
    },
  };
}
