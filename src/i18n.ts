export type Lang = "en" | "fr";
export type Text = { en: string; fr: string };

export const LANGS: Lang[] = ["en", "fr"];

/** Discord locales and Accept-Language values: French if it starts with "fr", English otherwise. */
export const langOf = (locale?: string | null): Lang => (locale?.trim().toLowerCase().startsWith("fr") ? "fr" : "en");

export const tx = (en: string, fr: string): Text => ({ en, fr });

/** Picks a string for `lang`; bind it once per handler: `const t = tr(lang)`. */
export const tr = (lang: Lang) => (en: string, fr: string) => (lang === "fr" ? fr : en);
