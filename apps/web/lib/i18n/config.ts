export const locales = ["en", "fr"] as const;

export type Locale = (typeof locales)[number];

export const defaultLocale: Locale = "en";

export const localeLabels: Record<Locale, string> = {
  en: "English",
  fr: "Français",
};

export const localeCookieName = "pontria_locale";
export const localeCookieMaxAge = 60 * 60 * 24 * 365;

export function normalizeLocale(value: unknown): Locale {
  return value === "fr" ? "fr" : defaultLocale;
}

export function intlLocale(locale: Locale): string {
  return locale === "fr" ? "fr-FR" : "en-US";
}
