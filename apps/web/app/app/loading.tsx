import { Skeleton } from "@ha-manager/ui/skeleton";
import { getTranslations } from "../../lib/i18n/server";

export default async function Loading() {
  const t = await getTranslations();
  return (
    <div
      aria-label={t("Loading workspace")}
      className="grid gap-6"
      role="status"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="grid gap-2">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-8 w-56" />
          <Skeleton className="h-4 w-full max-w-xl" />
        </div>
        <div className="flex flex-wrap gap-2">
          <Skeleton className="h-8 w-36" />
          <Skeleton className="h-8 w-24" />
        </div>
      </div>
      <div className="grid gap-px overflow-hidden rounded-2xl border bg-border sm:grid-cols-2 lg:grid-cols-5">
        {["servers", "postgresql", "redis", "access", "alerts"].map((slot) => (
          <div className="grid gap-2 bg-card p-4 lg:p-5" key={slot}>
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-9 w-16" />
            <Skeleton className="h-3 w-28" />
          </div>
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        {["clusters", "alerts"].map((slot) => (
          <div
            className="grid content-start gap-3 rounded-2xl border bg-card p-6"
            key={slot}
          >
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-4 w-64" />
            <Skeleton className="mt-2 h-2 w-full" />
            {[0, 1, 2, 3, 4].map((row) => (
              <Skeleton className="h-10 w-full" key={row} />
            ))}
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {["activity", "access"].map((slot) => (
          <div
            className="grid content-start gap-3 rounded-2xl border bg-card p-6"
            key={slot}
          >
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-4 w-56" />
            {[0, 1, 2, 3].map((row) => (
              <Skeleton className="h-10 w-full" key={row} />
            ))}
          </div>
        ))}
      </div>
      <p className="sr-only">{t("Loading workspace…")}</p>
    </div>
  );
}
