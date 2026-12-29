"use client";

import { Button } from "@ha-manager/ui/button";
import { RefreshCw } from "@ha-manager/ui/icons";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { useTranslations } from "../../lib/i18n/client";
import { formatClock } from "./format";

export function OverviewRefresh({ updatedAt }: { updatedAt: string }) {
  const t = useTranslations();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-muted-foreground text-xs tabular-nums">
        {t("Updated at {time}", { time: formatClock(updatedAt) })}
      </span>
      <Button
        loading={pending}
        onClick={() => startTransition(() => router.refresh())}
        size="sm"
        type="button"
        variant="outline"
      >
        <RefreshCw aria-hidden="true" />
        {t("Refresh")}
      </Button>
    </div>
  );
}
