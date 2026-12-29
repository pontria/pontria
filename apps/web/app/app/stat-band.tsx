import { Card } from "@ha-manager/ui/card";
import type { LucideIcon } from "@ha-manager/ui/icons";
import Link from "next/link";
import type { ReactNode } from "react";

export type StatTone = "default" | "success" | "warning" | "error";

export type StatItem = {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  href?: string;
  icon?: LucideIcon;
  tone?: StatTone;
};

const valueTones: Record<StatTone, string> = {
  default: "text-foreground",
  success: "text-success-foreground",
  warning: "text-warning-foreground",
  error: "text-destructive-foreground",
};

const iconTones: Record<StatTone, string> = {
  default: "text-muted-foreground",
  success: "text-success",
  warning: "text-warning",
  error: "text-destructive",
};

const columnClasses: Record<number, string> = {
  2: "grid-cols-1 sm:grid-cols-2",
  3: "grid-cols-1 sm:grid-cols-3",
  4: "grid-cols-2 lg:grid-cols-4",
  5: "grid-cols-2 lg:grid-cols-5",
};

export function StatBand({
  items,
  columns = 4,
}: {
  items: StatItem[];
  columns?: 2 | 3 | 4 | 5;
}): React.ReactElement {
  const spanLastOnMobile = columns === 5 && items.length % 2 === 1;
  return (
    <Card className="min-w-0 overflow-hidden">
      <div
        className={`grid gap-px bg-border ${columnClasses[columns] ?? columnClasses[4]}`}
      >
        {items.map((item, index) => {
          const tone = item.tone ?? "default";
          const Icon = item.icon;
          const lastSpan =
            spanLastOnMobile && index === items.length - 1
              ? "col-span-2 lg:col-span-1"
              : "";
          const cellClass = `grid min-w-0 content-start gap-1.5 bg-card p-3 sm:p-4 lg:p-5 ${lastSpan}`;
          const content = (
            <>
              <span className="flex min-w-0 items-center justify-between gap-2">
                <span className="font-medium text-muted-foreground text-xs sm:text-sm">
                  {item.label}
                </span>
                {Icon && (
                  <Icon
                    aria-hidden="true"
                    className={`size-4 shrink-0 ${iconTones[tone]}`}
                  />
                )}
              </span>
              <span
                className={`font-semibold text-2xl tabular-nums tracking-tight lg:text-3xl ${valueTones[tone]}`}
              >
                {item.value}
              </span>
              {item.hint !== undefined && (
                <span className="text-muted-foreground text-xs leading-5">
                  {item.hint}
                </span>
              )}
            </>
          );
          return item.href ? (
            <Link
              className={`${cellClass} outline-none transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset`}
              href={item.href}
              key={item.label}
              prefetch={false}
            >
              {content}
            </Link>
          ) : (
            <div className={cellClass} key={item.label}>
              {content}
            </div>
          );
        })}
      </div>
    </Card>
  );
}
