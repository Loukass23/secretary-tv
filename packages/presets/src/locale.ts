export type Lang = "en" | "fr";
export type Text = Record<Lang, string>;

export interface Locale {
  lang: Lang;
  /** ISO 3166-1, for what streams where. */
  region: string;
}

/** Where the family's services can be looked up. */
export const REGIONS = ["FR", "BE", "CH", "LU", "CA", "US", "GB"] as const;

export const localeId = (l: Locale) => `${l.lang}-${l.region}`;
export function parseLocale(raw: string): Locale | null {
  const m = /^(en|fr)-([A-Z]{2})$/.exec(raw);
  return m && (REGIONS as readonly string[]).includes(m[2]) ? { lang: m[1] as Lang, region: m[2] } : null;
}
