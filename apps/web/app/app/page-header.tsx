import type { ReactNode } from "react";

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
      <div className="grid min-w-0 gap-1.5">
        <h1 className="font-bold text-2xl tracking-tight">{title}</h1>
        {description && (
          <p className="max-w-3xl text-muted-foreground text-sm text-pretty">
            {description}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex max-w-full flex-wrap items-center gap-2 sm:ms-auto sm:justify-end">
          {actions}
        </div>
      )}
    </header>
  );
}
