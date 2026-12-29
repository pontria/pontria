import { database } from "@ha-manager/db";
import { cookies } from "next/headers";
import { cache } from "react";
import { setFormatLocale } from "../../app/app/format";
import { type Locale, localeCookieName, normalizeLocale } from "./config";
import { createTranslator, type Translate } from "./translate";

export const getCookieLocale = cache(async (): Promise<Locale> => {
  const store = await cookies();
  return normalizeLocale(store.get(localeCookieName)?.value);
});

export const getFallbackLocale = cache(async (): Promise<Locale> => {
  try {
    const db = await database();
    const workspace = await db.workspace.findUnique({
      where: { instance: 1 },
      select: { locale: true },
    });
    if (workspace) {
      const locale = normalizeLocale(workspace.locale);
      setFormatLocale(locale);
      return locale;
    }
  } catch {
    // Before migrations or when the database is unavailable, use the cookie.
  }
  const locale = await getCookieLocale();
  setFormatLocale(locale);
  return locale;
});

export const getRequestLocale = getFallbackLocale;

export async function getTranslations(): Promise<Translate> {
  return createTranslator(await getRequestLocale());
}
