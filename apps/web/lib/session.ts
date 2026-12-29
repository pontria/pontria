import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { currentActor } from "./api";

export const requireActor = cache(async () => {
  const actor = await currentActor(new Headers(await headers()));
  if (!actor) redirect("/login");
  return actor;
});
