"use client";

import { Button } from "@ha-manager/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@ha-manager/ui/card";
import { useTranslations } from "../lib/i18n/client";

export default function AppError({ reset }: { reset: () => void }) {
  const t = useTranslations();
  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>
            <h1 className="font-semibold text-xl">
              {t("The panel is unavailable")}
            </h1>
          </CardTitle>
          <CardDescription>
            {t("Please try again in a moment.")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button onClick={reset}>{t("Try again")}</Button>
        </CardContent>
      </Card>
    </main>
  );
}
