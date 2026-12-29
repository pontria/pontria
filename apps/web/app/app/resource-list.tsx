"use client";

import { Button } from "@ha-manager/ui/button";
import { Card } from "@ha-manager/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@ha-manager/ui/empty";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Boxes,
  type LucideIcon,
  Search,
} from "@ha-manager/ui/icons";
import { Input } from "@ha-manager/ui/input";
import { Skeleton } from "@ha-manager/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@ha-manager/ui/table";
import Link from "next/link";
import { type ReactNode, useMemo, useState } from "react";
import { useTranslations } from "../../lib/i18n/client";
import { intlLocale } from "../../lib/i18n/config";
import { getFormatLocale } from "./format";
import { PageHeader } from "./page-header";
import { scrollableTableRegion } from "./scrollable-table-region";
import { useUrlParamState } from "./use-url-state";

type ListItem = {
  id: string;
  name: string;
  description?: string;
  status?: ReactNode;
};

function normalize(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
}

export function ResourceList({
  href,
  items,
  label,
  empty,
  pageOnly = false,
  icon: Icon = Boxes,
  toolbar,
}: {
  href: string;
  items: ListItem[];
  label: string;
  empty: string;
  pageOnly?: boolean;
  icon?: LucideIcon;
  toolbar?: ReactNode;
}) {
  const t = useTranslations();
  const [query, setQuery] = useUrlParamState("q");
  const [sort, setSort] = useState<"asc" | "desc" | null>(null);
  const search = normalize(query.trim());
  const visible = useMemo(() => {
    const filtered = items.filter((item) =>
      normalize([item.name, item.description].join(" ")).includes(search),
    );
    if (!sort) return filtered;
    return [...filtered].sort(
      (left, right) =>
        left.name.localeCompare(right.name, intlLocale(getFormatLocale()), {
          numeric: true,
          sensitivity: "base",
        }) * (sort === "asc" ? 1 : -1),
    );
  }, [items, search, sort]);
  function toggleSort() {
    setSort((current) => (current === "asc" ? "desc" : "asc"));
  }
  if (items.length === 0) {
    return (
      <div className="grid gap-3">
        {toolbar && (
          <div className="flex flex-wrap items-center justify-end gap-2">
            {toolbar}
          </div>
        )}
        <Card>
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{empty}</EmptyTitle>
            </EmptyHeader>
          </Empty>
        </Card>
      </div>
    );
  }
  return (
    <div className="grid min-w-0 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:max-w-sm">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 z-10 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            aria-label={t("Search · {label}", { label })}
            className="w-full [&_input]:ps-9"
            onChange={(event) => setQuery(event.target.value)}
            placeholder={pageOnly ? t("Search this page") : t("Search")}
            type="search"
            value={query}
          />
        </div>
        {toolbar && (
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:shrink-0">
            {toolbar}
          </div>
        )}
      </div>
      <Card className="min-w-0 overflow-hidden">
        {visible.length > 0 ? (
          <Table render={scrollableTableRegion(label)}>
            <TableHeader>
              <TableRow>
                <TableHead
                  aria-sort={
                    sort === "asc"
                      ? "ascending"
                      : sort === "desc"
                        ? "descending"
                        : "none"
                  }
                  className="ps-4"
                >
                  <button
                    className="inline-flex items-center gap-1 rounded-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={toggleSort}
                    type="button"
                  >
                    {t("Resource")}
                    {sort === "asc" ? (
                      <ArrowUp aria-hidden="true" className="size-3.5" />
                    ) : sort === "desc" ? (
                      <ArrowDown aria-hidden="true" className="size-3.5" />
                    ) : (
                      <ArrowUpDown
                        aria-hidden="true"
                        className="size-3.5 opacity-60"
                      />
                    )}
                    <span className="sr-only">
                      {sort === "asc"
                        ? t("Sort by name descending")
                        : t("Sort by name ascending")}
                    </span>
                  </button>
                </TableHead>
                <TableHead className="pe-4 text-right">{t("State")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((item) => (
                <TableRow key={item.id}>
                  <TableCell className="ps-4">
                    <Link
                      className="flex min-w-0 items-center gap-2.5 py-1 outline-none focus-visible:rounded-lg focus-visible:ring-2 focus-visible:ring-ring"
                      href={`${href}/${encodeURIComponent(item.id)}`}
                      prefetch={false}
                    >
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-md border bg-muted/40 text-muted-foreground">
                        <Icon aria-hidden="true" className="size-4" />
                      </span>
                      <span className="grid min-w-0 gap-0.5">
                        <span className="wrap-anywhere font-medium text-sm">
                          {item.name}
                        </span>
                        {item.description && (
                          <span className="wrap-anywhere text-muted-foreground text-xs">
                            {item.description}
                          </span>
                        )}
                      </span>
                    </Link>
                  </TableCell>
                  <TableCell className="pe-4 text-right">
                    {item.status}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{t("No results")}</EmptyTitle>
              <EmptyDescription>{t("Try another name.")}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
      </Card>
    </div>
  );
}

export function ResourceHeader({
  href,
  label,
  name,
  description,
  unavailable,
}: {
  href: string;
  label: string;
  name: string | undefined;
  description?: string;
  unavailable?: boolean;
}) {
  const t = useTranslations();
  return (
    <div className="grid gap-2">
      <div>
        <Button
          className="-ms-2 text-muted-foreground"
          render={<Link href={href} />}
          size="sm"
          variant="ghost"
        >
          {t("Back · {label}", { label })}
        </Button>
      </div>
      {name ? (
        <PageHeader {...(description ? { description } : {})} title={name} />
      ) : unavailable ? (
        <PageHeader title={t("Resource unavailable")} />
      ) : (
        <div aria-label={t("Loading details")} role="status">
          <Skeleton className="h-8 w-40" />
        </div>
      )}
    </div>
  );
}
