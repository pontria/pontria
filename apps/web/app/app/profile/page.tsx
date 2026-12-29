import { database } from "@ha-manager/db";
import { getTranslations } from "../../../lib/i18n/server";
import { requireActor } from "../../../lib/session";
import { PageHeader } from "../page-header";
import { ProfileForm } from "./profile-form";

export default async function ProfilePage() {
  const t = await getTranslations();
  const actor = await requireActor();
  const db = await database();
  const [user, workspace, account] = await Promise.all([
    db.user.findUniqueOrThrow({
      where: { id: actor.userId },
      select: { name: true, email: true, createdAt: true },
    }),
    db.workspace.findUniqueOrThrow({
      where: { id: actor.workspaceId },
      select: { name: true },
    }),
    db.account.findFirst({
      where: {
        userId: actor.userId,
        providerId: "credential",
        password: { not: null },
      },
      select: { id: true },
    }),
  ]);
  return (
    <section className="grid gap-6">
      <PageHeader
        description={t("Update your name, email address, and password.")}
        title={t("My profile")}
      />
      <ProfileForm
        initialProfile={{
          name: user.name,
          email: user.email,
          createdAt: user.createdAt.toISOString(),
          role: actor.role,
          workspaceName: workspace.name,
          hasPassword: Boolean(account),
        }}
      />
    </section>
  );
}
