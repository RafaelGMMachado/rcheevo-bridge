import { en, type TranslationKey } from "./locales/en";
import { ptBR } from "./locales/pt-BR";

export type { TranslationKey } from "./locales/en";

/** A locale may leave keys out: they fall back to English. */
export type TranslationCatalog = Readonly<Partial<Record<TranslationKey, string>>>;

/**
 * Languages the UI ships, as BCP 47 tags. To add one, write `locales/<tag>.ts` as a
 * `TranslationCatalog`, then list it here and in `CATALOGS`.
 */
export const SUPPORTED_LANGUAGES = ["en", "pt-BR"] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];
export const DEFAULT_LANGUAGE: SupportedLanguage = "en";

/** The stored choice: follow the system, or one fixed language. */
export const LANGUAGE_PREFERENCE_OPTIONS = ["system", ...SUPPORTED_LANGUAGES] as const;
export type LanguagePreference = (typeof LANGUAGE_PREFERENCE_OPTIONS)[number];

const CATALOGS: Readonly<Record<SupportedLanguage, TranslationCatalog>> = { en, "pt-BR": ptBR };

/** Each language's name in that language, so a reader can find their own in the list. */
const LANGUAGE_NATIVE_NAMES: Readonly<Record<SupportedLanguage, string>> = {
  en: "English",
  "pt-BR": "Português (Brasil)",
};

export function isSupportedLanguage(value: unknown): value is SupportedLanguage {
  return typeof value === "string" && (SUPPORTED_LANGUAGES as readonly string[]).includes(value);
}

export function normalizeLanguagePreference(value: unknown): LanguagePreference {
  return value === "system" || isSupportedLanguage(value) ? value : "system";
}

export function getLanguageNativeName(language: SupportedLanguage): string {
  return LANGUAGE_NATIVE_NAMES[language];
}

/**
 * Steam reports its UI language by name ("brazilian", "schinese"), not as a BCP 47 tag.
 * Names missing here are ignored, so detection falls through to the next candidate.
 */
const STEAM_LANGUAGE_TAGS: Readonly<Record<string, string>> = {
  arabic: "ar",
  bulgarian: "bg",
  schinese: "zh-CN",
  tchinese: "zh-TW",
  czech: "cs",
  danish: "da",
  dutch: "nl",
  english: "en",
  finnish: "fi",
  french: "fr",
  german: "de",
  greek: "el",
  hungarian: "hu",
  indonesian: "id",
  italian: "it",
  japanese: "ja",
  koreana: "ko",
  korean: "ko",
  malay: "ms",
  norwegian: "no",
  polish: "pl",
  portuguese: "pt-PT",
  brazilian: "pt-BR",
  romanian: "ro",
  russian: "ru",
  spanish: "es-ES",
  latam: "es-419",
  swedish: "sv",
  thai: "th",
  turkish: "tr",
  ukrainian: "uk",
  vietnamese: "vi",
};

/** Turns a Steam language name or a locale tag ("pt_BR", "en-us") into a tidy BCP 47 tag. */
export function toLanguageTag(value: string): string | undefined {
  const trimmed = value.trim();
  if (trimmed.length === 0) return undefined;
  const steamTag = STEAM_LANGUAGE_TAGS[trimmed.toLowerCase()];
  if (steamTag !== undefined) return steamTag;
  const parts = trimmed.replace(/_/gu, "-").split("-").filter((part) => part.length > 0);
  if (parts.length === 0 || !/^[a-z]{2,3}$/iu.test(parts[0]!)) return undefined;
  return parts
    .map((part, index) => index === 0 ? part.toLowerCase() : part.length === 2 ? part.toUpperCase() : part)
    .join("-");
}

/**
 * Picks the first supported language among the system's candidates, most preferred first.
 * A tag matches its exact language first, then any shipped language with the same base
 * ("pt-PT" and "pt" get "pt-BR"). Anything unknown or unsupported falls back to English.
 */
export function matchSupportedLanguage(candidates: readonly string[]): SupportedLanguage {
  for (const candidate of candidates) {
    const tag = toLanguageTag(candidate);
    if (tag === undefined) continue;
    const exact = SUPPORTED_LANGUAGES.find((language) => language.toLowerCase() === tag.toLowerCase());
    if (exact !== undefined) return exact;
    const base = tag.split("-")[0]!.toLowerCase();
    const byBase = SUPPORTED_LANGUAGES.find((language) => language.split("-")[0]!.toLowerCase() === base);
    if (byBase !== undefined) return byBase;
  }
  return DEFAULT_LANGUAGE;
}

export function resolveLanguage(
  preference: LanguagePreference,
  systemCandidates: readonly string[],
): SupportedLanguage {
  return preference === "system" ? matchSupportedLanguage(systemCandidates) : preference;
}

export type TranslationParams = Readonly<Record<string, string | number>>;
export type Translate = (key: TranslationKey, params?: TranslationParams) => string;

export function translate(
  language: SupportedLanguage,
  key: TranslationKey,
  params?: TranslationParams,
): string {
  const template = CATALOGS[language][key] ?? en[key];
  if (params === undefined) return template;
  return template.replace(/\{(\w+)\}/gu, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

export function createTranslator(language: SupportedLanguage): Translate {
  return (key, params) => translate(language, key, params);
}
