"use client";

import type { serverUsageView } from "@ha-manager/contracts";
import { Card } from "@ha-manager/ui/card";
import { Skeleton } from "@ha-manager/ui/skeleton";
import { useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { useLocale, useTranslations } from "../../../lib/i18n/client";
import { intlLocale } from "../../../lib/i18n/config";
import type { Translate } from "../../../lib/i18n/translate";
import { Section } from "../section";

type Usage = z.infer<typeof serverUsageView>;
type Point = {
  at: number;
  cpuPercent: number;
  memoryPercent: number;
  rxBytesPerSec: number;
  txBytesPerSec: number;
};

const windowMs = 50_000;
const pauseMs = 3_000;

function formatPercent(value: number, locale: string, t: Translate) {
  return t("{value}%", {
    value: value.toLocaleString(locale, {
      maximumFractionDigits: 2,
      minimumFractionDigits: 2,
    }),
  });
}

function formatRate(bytesPerSec: number, locale: string, t: Translate) {
  if (bytesPerSec < 1024)
    return t("{value} B/s", {
      value: bytesPerSec.toLocaleString(locale, { maximumFractionDigits: 0 }),
    });
  if (bytesPerSec < 1024 * 1024)
    return t("{value} KB/s", {
      value: (bytesPerSec / 1024).toLocaleString(locale, {
        maximumFractionDigits: 2,
      }),
    });
  return t("{value} MB/s", {
    value: (bytesPerSec / (1024 * 1024)).toLocaleString(locale, {
      maximumFractionDigits: 2,
    }),
  });
}

function Sparkline({
  values,
  color,
  label,
  currentValue,
}: {
  values: number[];
  color: string;
  label: string;
  currentValue: string;
}) {
  const t = useTranslations();
  const width = 240;
  const height = 56;
  const max = Math.max(...values, 0.01);
  const points = values
    .map((value, index) => {
      const x =
        values.length === 1 ? width : (index / (values.length - 1)) * width;
      const y = height - (value / max) * (height - 4) - 2;
      return `${x},${y}`;
    })
    .join(" ");
  return (
    <svg
      aria-label={t(
        "{label} over the last 50 seconds. Current value: {value}.",
        { label, value: currentValue },
      )}
      className="h-14 w-full"
      preserveAspectRatio="none"
      role="img"
      viewBox={`0 0 ${width} ${height}`}
    >
      {values.length > 1 && (
        <polyline
          fill="none"
          points={points}
          stroke={color}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.75"
          vectorEffect="non-scaling-stroke"
        />
      )}
    </svg>
  );
}

function UsageCard({
  title,
  value,
  values,
  color,
}: {
  title: string;
  value: string;
  values: number[];
  color: string;
}) {
  return (
    <Card className="min-w-0 gap-2 overflow-hidden p-3">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-muted-foreground text-xs">{title}</p>
        <p className="font-medium text-sm tabular-nums">{value}</p>
      </div>
      <Sparkline
        color={color}
        currentValue={value}
        label={title}
        values={values}
      />
      <div className="flex justify-between overflow-hidden text-muted-foreground text-xs tabular-nums">
        <span>50s</span>
        <span>40s</span>
        <span>30s</span>
        <span>20s</span>
        <span>10s</span>
      </div>
    </Card>
  );
}

export function ServerUsage({
  serverId,
  enabled,
}: {
  serverId: string;
  enabled: boolean;
}) {
  const t = useTranslations();
  const locale = intlLocale(useLocale());
  const [points, setPoints] = useState<Point[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(enabled);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!enabled) {
      setPoints([]);
      setError("");
      setLoading(false);
      return;
    }
    let active = true;
    let inFlight = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const stop = () => {
      abortRef.current?.abort();
      abortRef.current = null;
      if (timer) clearTimeout(timer);
    };

    const tick = async () => {
      if (!active || document.hidden || inFlight) return;
      inFlight = true;
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const response = await fetch(
          `/api/v1/servers/${encodeURIComponent(serverId)}/usage`,
          { cache: "no-store", signal: controller.signal },
        );
        if (!response.ok) {
          const body: { message?: string } = await response
            .json()
            .catch(() => ({}));
          throw new Error(body.message ?? t("Could not read usage."));
        }
        const sample = (await response.json()) as Usage;
        if (!active) return;
        const now = Date.now();
        setPoints((current) =>
          [
            ...current,
            {
              at: now,
              cpuPercent: sample.cpuPercent,
              memoryPercent: sample.memoryPercent,
              rxBytesPerSec: sample.rxBytesPerSec,
              txBytesPerSec: sample.txBytesPerSec,
            },
          ].filter((point) => now - point.at <= windowMs),
        );
        setError("");
      } catch (failure) {
        if (!active || controller.signal.aborted) return;
        setError(
          failure instanceof Error
            ? failure.message
            : t("Could not read usage."),
        );
      } finally {
        inFlight = false;
        if (abortRef.current === controller) abortRef.current = null;
        if (active) {
          setLoading(false);
          if (!document.hidden) timer = setTimeout(() => void tick(), pauseMs);
        }
      }
    };

    const onVisibility = () => {
      if (document.hidden) stop();
      else if (active) void tick();
    };

    setLoading(true);
    void tick();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      active = false;
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled, serverId, t]);

  if (!enabled) {
    return (
      <Section title={t("Usage")}>
        <p className="text-muted-foreground text-sm">
          {t(
            "Metrics appear after SSH verification, for operators and administrators.",
          )}
        </p>
      </Section>
    );
  }

  const latest = points.at(-1);
  return (
    <Section title={t("Usage")}>
      <div className="grid gap-3">
        {error && (
          <p className="text-destructive text-sm" role="alert">
            {error}
          </p>
        )}
        {loading && !latest ? (
          <div
            aria-label={t("Loading usage")}
            className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4"
            role="status"
          >
            {["cpu", "mem", "rx", "tx"].map((slot) => (
              <Skeleton className="h-28 w-full" key={slot} />
            ))}
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">
            <UsageCard
              color="var(--chart-1)"
              title={t("CPU usage")}
              value={latest ? formatPercent(latest.cpuPercent, locale, t) : "–"}
              values={points.map((point) => point.cpuPercent)}
            />
            <UsageCard
              color="var(--chart-2)"
              title={t("Memory usage")}
              value={
                latest ? formatPercent(latest.memoryPercent, locale, t) : "–"
              }
              values={points.map((point) => point.memoryPercent)}
            />
            <UsageCard
              color="var(--chart-3)"
              title={t("Download")}
              value={latest ? formatRate(latest.rxBytesPerSec, locale, t) : "–"}
              values={points.map((point) => point.rxBytesPerSec)}
            />
            <UsageCard
              color="var(--chart-4)"
              title={t("Upload")}
              value={latest ? formatRate(latest.txBytesPerSec, locale, t) : "–"}
              values={points.map((point) => point.txBytesPerSec)}
            />
          </div>
        )}
      </div>
    </Section>
  );
}
