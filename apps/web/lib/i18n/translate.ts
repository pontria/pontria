import type { Locale } from "./config";
import { enMessages } from "./messages/en";
import { frMessages } from "./messages/fr";

export type TranslationParams = Record<string, string | number>;
export type Translate = (key: string, params?: TranslationParams) => string;

const catalogs: Record<Locale, Record<string, string>> = {
  en: enMessages,
  fr: frMessages,
};

export function translate(
  locale: Locale,
  key: string,
  params?: TranslationParams,
): string {
  // English is the source language: message keys are already English. French
  // and any future locales are looked up in their message catalog.
  const template = catalogs[locale][key] ?? enMessages[key] ?? key;
  if (!params) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

export function createTranslator(locale: Locale): Translate {
  return (key, params) => translate(locale, key, params);
}

export function hasMessage(locale: Locale, key: string): boolean {
  return Object.hasOwn(catalogs[locale], key);
}
