import { defaultLocale, intlLocale, type Locale } from "../../lib/i18n/config";

let activeLocale: Locale = defaultLocale;

export function setFormatLocale(locale: Locale) {
  activeLocale = locale;
}

export function getFormatLocale(): Locale {
  return activeLocale;
}

function formatters(locale: Locale) {
  const tag = intlLocale(locale);
  return {
    dateTime: new Intl.DateTimeFormat(tag, {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone: "UTC",
    }),
    date: new Intl.DateTimeFormat(tag, {
      day: "2-digit",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }),
    shortDateTime: new Intl.DateTimeFormat(tag, {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone: "UTC",
    }),
    clock: new Intl.DateTimeFormat(tag, {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
      timeZone: "UTC",
    }),
    number: new Intl.NumberFormat(tag),
    plural: new Intl.PluralRules(tag),
  };
}

const cache = new Map<Locale, ReturnType<typeof formatters>>();

function currentFormatters() {
  let value = cache.get(activeLocale);
  if (!value) {
    value = formatters(activeLocale);
    cache.set(activeLocale, value);
  }
  return value;
}

function toDate(value: string | Date | null | undefined): Date | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDateTime(
  value: string | Date | null | undefined,
  fallback = "—",
): string {
  const date = toDate(value);
  return date ? `${currentFormatters().dateTime.format(date)} UTC` : fallback;
}

export function formatDate(
  value: string | Date | null | undefined,
  fallback = "—",
): string {
  const date = toDate(value);
  return date ? currentFormatters().date.format(date) : fallback;
}

export function formatShortDateTime(
  value: string | Date | null | undefined,
  fallback = "—",
): string {
  const date = toDate(value);
  return date
    ? `${currentFormatters().shortDateTime.format(date)} UTC`
    : fallback;
}

export function formatClock(
  value: string | Date | null | undefined,
  fallback = "—",
): string {
  const date = toDate(value);
  return date ? `${currentFormatters().clock.format(date)} UTC` : fallback;
}

export function formatNumber(value: number): string {
  return currentFormatters().number.format(value);
}

export function plural(
  count: number,
  singular: string,
  pluralForm = `${singular}s`,
): string {
  return `${formatNumber(count)} ${
    currentFormatters().plural.select(count) === "one" ? singular : pluralForm
  }`;
}

export function pluralSuffix(count: number, pluralForm = "s"): string {
  return currentFormatters().plural.select(count) === "one" ? "" : pluralForm;
}
