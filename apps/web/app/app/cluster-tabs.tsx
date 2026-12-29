"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "../../lib/i18n/client";

export function ClusterTabs({
  items,
  label,
}: {
  items: { href: string; label: string }[];
  label?: string;
}) {
  const t = useTranslations();
  const pathname = usePathname();
  return (
    <nav
      aria-label={label ? t(label) : t("Cluster sections")}
      className="flex gap-5 overflow-x-auto border-b"
    >
      {items.map(({ href, label: itemLabel }) => {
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
            {itemLabel}
          </Link>
        );
      })}
    </nav>
  );
}
