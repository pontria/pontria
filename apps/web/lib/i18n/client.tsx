"use client";

import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
} from "react";
import { setFormatLocale } from "../../app/app/format";
import { persistLocaleCookie } from "./client-cookie";
import { defaultLocale, type Locale } from "./config";
import { createTranslator, type Translate } from "./translate";

type I18nContextValue = {
  locale: Locale;
  t: Translate;
};

const I18nContext = createContext<I18nContextValue>({
  locale: defaultLocale,
  t: createTranslator(defaultLocale),
});

export function I18nProvider({
  locale,
  children,
}: {
  locale: Locale;
  children: ReactNode;
}) {
  const value = useMemo<I18nContextValue>(() => {
    setFormatLocale(locale);
    return { locale, t: createTranslator(locale) };
  }, [locale]);
  useEffect(() => {
    document.documentElement.lang = locale;
    persistLocaleCookie(locale);
  }, [locale]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useTranslations(): Translate {
  return useContext(I18nContext).t;
}

export function useLocale(): Locale {
  return useContext(I18nContext).locale;
}
