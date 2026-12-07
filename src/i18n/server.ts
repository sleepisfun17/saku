import { cookies } from "next/headers";
import { localeCookieKey, normalizeLocale, type Locale } from ".";

export async function getServerLocale(): Promise<Locale> {
  const store = await cookies();
  return normalizeLocale(store.get(localeCookieKey)?.value);
}
