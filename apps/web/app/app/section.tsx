import { Card } from "@ha-manager/ui/card";
import type { ReactNode } from "react";

export function Section({
  title,
  status,
  actions,
  children,
  className,
  bodyClassName,
  headerClassName,
}: {
  title?: string;
  status?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  headerClassName?: string;
}) {
  return (
    <Card className={`min-w-0 overflow-hidden ${className ?? ""}`}>
      {(title || status || actions) && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 ${headerClassName ?? ""}`}
        >
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
            {title && (
              <h2 className="font-semibold text-sm leading-5">{title}</h2>
            )}
            {status}
          </div>
          {actions && (
            <div className="flex flex-wrap items-center gap-2">{actions}</div>
          )}
        </div>
      )}
      <div className={`p-4 sm:p-5 ${bodyClassName ?? ""}`}>{children}</div>
    </Card>
  );
}
