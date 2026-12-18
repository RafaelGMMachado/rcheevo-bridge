// Millennium entry point. Wires RetroAchievements into Steam's native achievement views and the
// game page badge for non-Steam shortcuts; everything else stays Decky-only for now.
import { useEffect, useState } from "react";
import { ButtonItem, definePlugin, DropdownItem, Field, PanelSection, PanelSectionRow, TextField, ToggleField } from "@steambrew/client";
import {
  getLanguageNativeName,
  isSupportedLanguage,
  LANGUAGE_PREFERENCE_OPTIONS,
  type LanguagePreference,
  type TranslationKey,
} from "@core/i18n";
import { getDeckyTranslator, useDeckySystemLanguage, useDeckyTranslation } from "@platform/decky/decky-i18n";
import { readDeckySettings, saveDeckySettings, useDeckySettings } from "@platform/decky/decky-settings";
import {
  ensureDeckyNativeSteamAchievementsRegistered,
  refreshDeckyNativeSteamAchievementsPage,
} from "@platform/decky/decky-native-steam-achievements";
import {
  applyDeckyNativeRetroAchievementsCommunityStats,
  setDeckyNativeRetroAchievementsProjectionPublishedListener,
} from "@platform/decky/decky-native-retroachievements-projection";
import {
  ensureDeckyGamePageAchievementRoutePatchRegistered,
} from "@platform/decky/decky-game-page-achievement-bubble";
import {
  deckyGamePageAchievementBadgeShowsLoadedGames,
  setDeckyGamePageAchievementBadgeShowsLoadedGames,
  setDeckyGamePageAchievementBadgeUnavailableLabels,
  type DeckyGamePageAchievementBadgeUnavailableLabel,
} from "@platform/decky/decky-game-page-achievement-badge-presentation";
import {
  deferDeckyRetroAchievementsCommunityStats,
  loadDeferredDeckyRetroAchievementsCommunityStats,
} from "@platform/decky/decky-app-services";
import { readDeckyStorageText, writeDeckyStorageText } from "@platform/decky/storage";

// Off by default: once a game's achievements load, the native views show them and the badge
// only repeats them. The badge still shows while loading and for shortcuts without achievements.
const BADGE_SHOWS_LOADED_GAMES_STORAGE_KEY = "rcheevo-bridge:badge-shows-loaded-games";

function readBadgeShowsLoadedGames(): boolean {
  return readDeckyStorageText(BADGE_SHOWS_LOADED_GAMES_STORAGE_KEY) === "true";
}

function LanguageSettings(): JSX.Element {
  const t = useDeckyTranslation();
  const { language } = useDeckySettings();
  const systemLanguage = useDeckySystemLanguage();
  const label = (preference: LanguagePreference): string => preference === "system"
    ? t("settings.language.system", { language: getLanguageNativeName(systemLanguage) })
    : isSupportedLanguage(preference) ? getLanguageNativeName(preference) : preference;
  return (
    <PanelSection title={t("panel.general")}>
      <PanelSectionRow>
        <DropdownItem
          label={t("settings.language.label")}
          description={t("settings.language.description")}
          rgOptions={LANGUAGE_PREFERENCE_OPTIONS.map((option) => ({ data: option, label: label(option) }))}
          selectedOption={language}
          onChange={(option) => { void saveDeckySettings({ ...readDeckySettings(), language: option.data as LanguagePreference }); }}
        />
      </PanelSectionRow>
    </PanelSection>
  );
}

function BadgeSettings(): JSX.Element {
  const t = useDeckyTranslation();
  const [showsLoadedGames, setShowsLoadedGames] = useState(deckyGamePageAchievementBadgeShowsLoadedGames());
  return (
    <PanelSection title={t("panel.badge.title")}>
      <PanelSectionRow>
        <ToggleField
          label={t("panel.badge.showLoaded")}
          description={t("panel.badge.showLoadedDescription")}
          checked={showsLoadedGames}
          onChange={(value: boolean) => {
            writeDeckyStorageText(BADGE_SHOWS_LOADED_GAMES_STORAGE_KEY, String(value));
            setDeckyGamePageAchievementBadgeShowsLoadedGames(value);
            setShowsLoadedGames(value);
          }}
        />
      </PanelSectionRow>
    </PanelSection>
  );
}
import {
  clearDeckyRetroAchievementsAccountState,
  loadDeckyProviderConfig,
  useDeckyProviderConfig,
  writeDeckyRetroAchievementsProviderConfig,
} from "@platform/decky/providers/retroachievements/config";
import { RETROACHIEVEMENTS_PROVIDER_ID } from "../../src/providers/retroachievements";
// The shared source lazy-loads these with import(); ttc emits a single IIFE, so they are pulled
// into the entry chunk here to keep rollup from code-splitting.
import { call } from "@decky/api";
import {
  prewarmDeckyRetroAchievementsShortcutMapping,
  RA_GAME_WITHOUT_ACHIEVEMENTS_REASON,
} from "@platform/decky/decky-game-page-achievement-summary";

// Badge text for shortcuts without RetroAchievements, by summary reason code. Codes not listed
// (network or credential problems) keep the badge hidden rather than claim the game has none.
type UnavailableBadgeKeys = { readonly title: TranslationKey; readonly detail: TranslationKey };
const NOT_RECOGNIZED: UnavailableBadgeKeys = { title: "badge.rom", detail: "badge.romNotRecognized" };
const ROM_NOT_FOUND: UnavailableBadgeKeys = { title: "badge.rom", detail: "badge.romNotFound" };
const CONSOLE_NOT_ON_RA: UnavailableBadgeKeys = { title: "badge.unsupported", detail: "badge.consoleNotOnRa" };
const UNAVAILABLE_BADGE_LABELS: Readonly<Record<string, UnavailableBadgeKeys>> = {
  "hash-not-in-ra-catalogue": { title: "badge.unsupported", detail: "badge.gameNotOnRa" },
  [RA_GAME_WITHOUT_ACHIEVEMENTS_REASON]: { title: "badge.onRaNoAchievements", detail: "badge.noAchievements" },
  "ra-platform-unsupported": CONSOLE_NOT_ON_RA,
  "console-id-unavailable": CONSOLE_NOT_ON_RA,
  "rom-path-unavailable": ROM_NOT_FOUND,
  "rom-file-unreadable": ROM_NOT_FOUND,
  "rom-unreadable": ROM_NOT_FOUND,
  "archive-unsupported-on-windows": { title: "badge.rom", detail: "badge.zipUnsupported" },
  "ambiguous-hash-match": NOT_RECOGNIZED,
  "ambiguous-rom-hash-candidates": NOT_RECOGNIZED,
  "too-many-game-path-candidates": NOT_RECOGNIZED,
  "invalid-file": NOT_RECOGNIZED,
  "unsupported-console": NOT_RECOGNIZED,
};

function resolveUnavailableBadgeLabel(reason: string): DeckyGamePageAchievementBadgeUnavailableLabel | undefined {
  const keys = UNAVAILABLE_BADGE_LABELS[reason];
  if (keys === undefined) return undefined;
  const t = getDeckyTranslator();
  return { title: t(keys.title), detail: t(keys.detail) };
}

// Identifies every shortcut's RetroAchievements game in the background, well after Steam has
// settled, so the first visit to a game page does not wait for the console catalogue.
const PREWARM_DELAY_MS = 30_000;
const PREWARM_GAP_MS = 250;

async function prewarmShortcutMappings(isCancelled: () => boolean): Promise<void> {
  const config = await loadDeckyProviderConfig(RETROACHIEVEMENTS_PROVIDER_ID);
  if (config?.hasApiKey !== true) return;
  const appIds = await call<[], string[]>("list_steam_shortcut_app_ids");
  for (const appId of appIds ?? []) {
    if (isCancelled()) return;
    try {
      await prewarmDeckyRetroAchievementsShortcutMapping(appId);
    } catch (error) {
      console.warn("[Rcheevo Bridge] prewarm failed for shortcut", appId, error);
    }
    await new Promise((resolve) => setTimeout(resolve, PREWARM_GAP_MS));
  }
}

function RetroAchievementsSettings(): JSX.Element {
  const t = useDeckyTranslation();
  const config = useDeckyProviderConfig(RETROACHIEVEMENTS_PROVIDER_ID);
  const [username, setUsername] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [message, setMessage] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void loadDeckyProviderConfig(RETROACHIEVEMENTS_PROVIDER_ID);
  }, []);

  useEffect(() => {
    if (config?.username !== undefined) setUsername(config.username);
  }, [config?.username]);

  const save = async (): Promise<void> => {
    setBusy(true);
    try {
      const result = await writeDeckyRetroAchievementsProviderConfig({ username: username.trim() }, apiKey);
      setMessage(result.userMessage);
      if (result.saved) setApiKey("");
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async (): Promise<void> => {
    setBusy(true);
    try {
      await clearDeckyRetroAchievementsAccountState();
      setUsername("");
      setApiKey("");
      setMessage(t("panel.ra.removed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <PanelSection title="RetroAchievements">
      <PanelSectionRow>
        <Field label={t("panel.ra.status")}>
          {config?.hasApiKey === true ? t("panel.ra.connectedAs", { username: config.username }) : t("panel.ra.notConnected")}
        </Field>
      </PanelSectionRow>
      <PanelSectionRow>
        <TextField label={t("panel.ra.username")} value={username} onChange={(event) => setUsername(event.currentTarget.value)} />
      </PanelSectionRow>
      <PanelSectionRow>
        <TextField
          label={t("panel.ra.apiKey")}
          description={t("panel.ra.apiKeyHint")}
          bIsPassword
          value={apiKey}
          onChange={(event) => setApiKey(event.currentTarget.value)}
        />
      </PanelSectionRow>
      <PanelSectionRow>
        <ButtonItem layout="below" disabled={busy} onClick={() => void save()}>{t("panel.ra.save")}</ButtonItem>
      </PanelSectionRow>
      {config?.hasApiKey === true && (
        <PanelSectionRow>
          <ButtonItem layout="below" disabled={busy} onClick={() => void disconnect()}>{t("panel.ra.disconnect")}</ButtonItem>
        </PanelSectionRow>
      )}
      {message !== undefined && (
        <PanelSectionRow>
          <Field>{message}</Field>
        </PanelSectionRow>
      )}
    </PanelSection>
  );
}

function TrophyIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true">
      <path
        fill="currentColor"
        d="M5 2h14v2h3v4a4 4 0 0 1-4 4h-.5A6 6 0 0 1 13 15.9V19h4v3H7v-3h4v-3.1A6 6 0 0 1 6.5 12H6a4 4 0 0 1-4-4V4h3V2zm0 4H4v2a2 2 0 0 0 1 1.7V6zm14 0v3.7A2 2 0 0 0 20 8V6h-1z"
      />
    </svg>
  );
}

// Millennium only lists a settings panel when title, icon and content are all set; its Plugin
// type does not declare title, so the object is widened instead of annotated.
const pluginTitle = { title: "Rcheevo Bridge" };

// Registration patches Steam internals; a failure there must leave the client usable.
function registerSafely(label: string, register: () => () => void): () => void {
  try {
    return register();
  } catch (error) {
    console.error(`[Rcheevo Bridge] ${label} registration failed`, error);
    return () => undefined;
  }
}

export default definePlugin(() => {
  // Show achievements as soon as they load; community stats fill the Community section later.
  // The backend serves one call at a time, so the stats requests start only once the
  // achievements are published; earlier they would queue ahead of the page's last calls.
  deferDeckyRetroAchievementsCommunityStats((gameId, stats) => {
    if (applyDeckyNativeRetroAchievementsCommunityStats(gameId, stats)) refreshDeckyNativeSteamAchievementsPage();
  });
  setDeckyNativeRetroAchievementsProjectionPublishedListener(loadDeferredDeckyRetroAchievementsCommunityStats);
  setDeckyGamePageAchievementBadgeShowsLoadedGames(readBadgeShowsLoadedGames());
  setDeckyGamePageAchievementBadgeUnavailableLabels(resolveUnavailableBadgeLabel);

  const removeNativeSteamAchievements = registerSafely("native achievements", ensureDeckyNativeSteamAchievementsRegistered);
  const removeGamePageBadge = registerSafely("game page badge", ensureDeckyGamePageAchievementRoutePatchRegistered);
  let dismounted = false;
  const prewarmTimer = setTimeout(() => {
    void prewarmShortcutMappings(() => dismounted).catch((error) =>
      console.warn("[Rcheevo Bridge] shortcut prewarm stopped", error));
  }, PREWARM_DELAY_MS);
  return {
    ...pluginTitle,
    icon: <TrophyIcon />,
    content: (
      <>
        <LanguageSettings />
        <RetroAchievementsSettings />
        <BadgeSettings />
      </>
    ),
    onDismount() {
      dismounted = true;
      clearTimeout(prewarmTimer);
      removeGamePageBadge();
      removeNativeSteamAchievements();
      deferDeckyRetroAchievementsCommunityStats(undefined);
      setDeckyNativeRetroAchievementsProjectionPublishedListener(undefined);
      setDeckyGamePageAchievementBadgeUnavailableLabels(undefined);
    },
  };
});
