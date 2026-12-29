import { database } from "@ha-manager/db";
import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { I18nProvider } from "../../lib/i18n/client";
import { normalizeLocale } from "../../lib/i18n/config";
import { createTranslator } from "../../lib/i18n/translate";
import { requireActor } from "../../lib/session";
import { setFormatLocale } from "./format";
import { AppShell } from "./shell";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const actor = await requireActor();
  const db = await database();
  const [member, workspace, cookieStore] = await Promise.all([
    db.user.findUniqueOrThrow({
      where: { id: actor.userId },
      select: { name: true },
    }),
    db.workspace.findUniqueOrThrow({
      where: { id: actor.workspaceId },
      select: { name: true, locale: true },
    }),
    cookies(),
  ]);
  const locale = normalizeLocale(workspace.locale);
  setFormatLocale(locale);
  const t = createTranslator(locale);
  const roles = {
    admin: t("Administrator"),
    operator: t("Operator"),
    viewer: t("Viewer"),
  };
  return (
    <I18nProvider locale={locale}>
      <AppShell
        admin={actor.role === "admin"}
        defaultOpen={cookieStore.get("sidebar_state")?.value !== "false"}
        name={member.name}
        roleLabel={roles[actor.role]}
        workspaceName={workspace.name}
      >
        {children}
      </AppShell>
    </I18nProvider>
  );
}
