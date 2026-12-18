import { createElement, Fragment, useMemo, useSyncExternalStore, type ReactNode } from "react";
import {
  createTranslator,
  matchSupportedLanguage,
  resolveLanguage,
  type SupportedLanguage,
  type Translate,
} from "@core/i18n";
import { readDeckySettings, useDeckySettings } from "./decky-settings";

interface SteamLocaleRuntime {
  readonly LocalizationManager?: {
    readonly m_rgLocalesToUse?: unknown;
  };
  readonly SteamClient?: {
    readonly Settings?: {
      readonly GetCurrentLanguage?: () => Promise<unknown> | unknown;
    };
  };
  readonly navigator?: {
    readonly languages?: readonly string[];
    readonly language?: string;
  };
}

let steamClientLanguage: string | undefined;
let steamClientLanguageRequested = false;
let systemLanguageRevision = 0;
const systemLanguageListeners = new Set<() => void>();

function runtime(): SteamLocaleRuntime {
  return globalThis as unknown as SteamLocaleRuntime;
}

function stringsOf(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

/** Asks Steam once for its UI language; the answer arrives later and re-renders subscribers. */
function requestSteamClientLanguage(): void {
  if (steamClientLanguageRequested) return;
  steamClientLanguageRequested = true;
  try {
    const result = runtime().SteamClient?.Settings?.GetCurrentLanguage?.();
    void Promise.resolve(result).then((language) => {
      if (typeof language !== "string" || language.trim().length === 0) return;
      steamClientLanguage = language;
      systemLanguageRevision += 1;
      for (const listener of systemLanguageListeners) listener();
    }, () => undefined);
  } catch {
    // Older clients lack the call: the other candidates still apply.
  }
}

/**
 * The system's languages, most preferred first: Steam's own UI language, then the browser
 * locales Steam's web view reports. Read lazily, since none of these exist outside Steam.
 */
export function getDeckySystemLanguageCandidates(): string[] {
  requestSteamClientLanguage();
  const current = runtime();
  return [
    ...(steamClientLanguage !== undefined ? [steamClientLanguage] : []),
    ...stringsOf(current.LocalizationManager?.m_rgLocalesToUse),
    ...stringsOf(current.navigator?.languages),
    ...(typeof current.navigator?.language === "string" ? [current.navigator.language] : []),
  ];
}

export function getDeckySystemLanguage(): SupportedLanguage {
  return matchSupportedLanguage(getDeckySystemLanguageCandidates());
}

/** The language in use now, for code outside React. */
export function getDeckyLanguage(): SupportedLanguage {
  return resolveLanguage(readDeckySettings().language, getDeckySystemLanguageCandidates());
}

/** A translator for the language in use now, for code outside React. */
export function getDeckyTranslator(): Translate {
  return createTranslator(getDeckyLanguage());
}

function subscribeSystemLanguage(listener: () => void): () => void {
  systemLanguageListeners.add(listener);
  return () => {
    systemLanguageListeners.delete(listener);
  };
}

function useSystemLanguageRevision(): number {
  return useSyncExternalStore(subscribeSystemLanguage, () => systemLanguageRevision, () => systemLanguageRevision);
}

export function useDeckySystemLanguage(): SupportedLanguage {
  const revision = useSystemLanguageRevision();
  return useMemo(() => getDeckySystemLanguage(), [revision]);
}

/** The language in use, following both the setting and the system language. */
export function useDeckyLanguage(): SupportedLanguage {
  const { language: preference } = useDeckySettings();
  const revision = useSystemLanguageRevision();
  return useMemo(
    () => resolveLanguage(preference, getDeckySystemLanguageCandidates()),
    [preference, revision],
  );
}

/** `const t = useDeckyTranslation(); t("settings.language.label")` */
export function useDeckyTranslation(): Translate {
  const language = useDeckyLanguage();
  return useMemo(() => createTranslator(language), [language]);
}

/**
 * Places React nodes into a translated string: `"Open {link} now"` with `{ link: <Link /> }`.
 * Translate first, leaving those placeholders out of the params, so translators can move
 * the link anywhere in the sentence.
 */
export function interpolateNodes(text: string, nodes: Readonly<Record<string, ReactNode>>): ReactNode[] {
  return text.split(/(\{\w+\})/u).filter((part) => part.length > 0).map((part, index) => {
    const name = /^\{(\w+)\}$/u.exec(part)?.[1];
    const node = name === undefined ? undefined : nodes[name];
    return createElement(Fragment, { key: index }, node === undefined ? part : node);
  });
}
