import { database } from "@ha-manager/db";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@ha-manager/ui/card";
import { getTranslations } from "../../lib/i18n/server";
import { PontriaLogo } from "../pontria-logo";
import { CredentialForm } from "./actions";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const t = await getTranslations();
  const db = await database();
  const initialized = Boolean(
    await db.workspace.findUnique({
      where: { instance: 1 },
      select: { id: true },
    }),
  );
  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <div className="grid w-full max-w-sm gap-6 lg:max-w-4xl lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-center lg:gap-12">
        <div className="flex items-center gap-3 lg:flex-col lg:items-start lg:gap-5">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-brand/25 bg-brand/10 text-brand shadow-xs/5 lg:size-12">
            <PontriaLogo className="size-5 lg:size-6" />
          </span>
          <div className="grid gap-0.5 lg:gap-2">
            <h1 className="font-semibold text-xl tracking-tight lg:text-2xl">
              Pontria
            </h1>
            <p className="text-muted-foreground text-sm text-pretty lg:max-w-sm">
              {t("HA cluster administration console.")}
            </p>
          </div>
        </div>
        <Card>
          <CardHeader>
            <CardTitle>
              {initialized ? t("Sign in") : t("Set up your workspace")}
            </CardTitle>
            <CardDescription>
              {initialized
                ? t("Access your administration workspace.")
                : t(
                    "Create the first administrator account with your installation token.",
                  )}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <CredentialForm initialized={initialized} />
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
