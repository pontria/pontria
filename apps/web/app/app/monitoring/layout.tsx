"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useTranslations } from "../../../lib/i18n/client";
import { PageHeader } from "../page-header";

const sections = [
  { href: "/app/monitoring", label: "Alerts" },
  { href: "/app/monitoring/metrics", label: "Metrics" },
];

export default function MonitoringLayout({
  children,
}: {
  children: ReactNode;
}) {
  const pathname = usePathname();
  const t = useTranslations();
  return (
    <section className="grid gap-4">
      <PageHeader
        description={t(
          "Alerts and metrics for supervised clusters. Cluster management remains available from its detail page.",
        )}
        title={t("Monitoring")}
      />
      <nav
        aria-label={t("Monitoring sections")}
        className="flex gap-5 overflow-x-auto border-b"
      >
        {sections.map(({ href, label }) => {
          const active = pathname === href;
          return (
            <Link
              aria-current={active ? "page" : undefined}
              className={`-mb-px whitespace-nowrap border-b-2 pb-2.5 font-medium text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                active
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
              href={href}
              key={href}
            >
              {t(label)}
            </Link>
          );
        })}
      </nav>
      {children}
    </section>
  );
}
