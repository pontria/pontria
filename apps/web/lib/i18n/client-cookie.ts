import { type Locale, localeCookieMaxAge, localeCookieName } from "./config";

export function persistLocaleCookie(locale: Locale) {
  // biome-ignore lint/suspicious/noDocumentCookie: Cookie Store API is not available in every supported browser.
  document.cookie = `${localeCookieName}=${locale}; path=/; max-age=${localeCookieMaxAge}; samesite=lax`;
}
