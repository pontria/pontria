import createClient from "openapi-fetch";
import type { paths } from "./generated/api";

export function createApiClient(
  options: Parameters<typeof createClient<paths>>[0],
) {
  return createClient<paths>(options);
}
