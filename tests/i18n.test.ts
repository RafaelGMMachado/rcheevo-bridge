import assert from "node:assert/strict";
import test from "node:test";
import {
  matchSupportedLanguage,
  normalizeLanguagePreference,
  resolveLanguage,
  toLanguageTag,
  translate,
} from "../src/core/i18n";
import {
  DEFAULT_ACHIEVEMENT_COMPANION_SETTINGS,
  formatCompletionProgressFilterLabel,
  formatRecentActivityInterval,
  parseAchievementCompanionSettings,
} from "../src/core/settings";

test("language preference defaults to the system language", () => {
  assert.equal(DEFAULT_ACHIEVEMENT_COMPANION_SETTINGS.language, "system");
  assert.equal(parseAchievementCompanionSettings(JSON.stringify({})).language, "system");
});

test("a saved language survives, and an unknown one falls back to the system language", () => {
  assert.equal(parseAchievementCompanionSettings(JSON.stringify({ language: "en" })).language, "en");
  assert.equal(normalizeLanguagePreference("xx"), "system");
  assert.equal(normalizeLanguagePreference(42), "system");
});

test("Steam language names and locale tags become BCP 47 tags", () => {
  assert.equal(toLanguageTag("brazilian"), "pt-BR");
  assert.equal(toLanguageTag("schinese"), "zh-CN");
  assert.equal(toLanguageTag("en_us"), "en-US");
  assert.equal(toLanguageTag("EN"), "en");
  assert.equal(toLanguageTag(""), undefined);
  assert.equal(toLanguageTag("not a locale"), undefined);
});

test("system languages match by exact tag or base language", () => {
  assert.equal(matchSupportedLanguage(["english"]), "en");
  assert.equal(matchSupportedLanguage(["en-GB"]), "en");
  assert.equal(matchSupportedLanguage(["brazilian", "en-US"]), "en");
});

test("an unknown or unsupported system language falls back to English", () => {
  assert.equal(matchSupportedLanguage([]), "en");
  assert.equal(matchSupportedLanguage(["klingon"]), "en");
  assert.equal(matchSupportedLanguage(["brazilian"]), "en");
  assert.equal(resolveLanguage("system", ["japanese"]), "en");
});

test("a fixed language preference ignores the system language", () => {
  assert.equal(resolveLanguage("en", ["brazilian"]), "en");
});

test("translations fill placeholders and keep unknown ones", () => {
  assert.equal(translate("en", "settings.language.system", { language: "English" }), "System default (English)");
  assert.equal(translate("en", "settings.language.system"), "System default ({language})");
});

test("core labels go through the catalog", () => {
  assert.equal(formatRecentActivityInterval("12w"), "12 weeks");
  assert.equal(formatCompletionProgressFilterLabel("unfinished"), "Unfinished");
});

test("React nodes fill placeholders anywhere in a translated sentence", async () => {
  const { interpolateNodes } = await import("../src/platform/decky/decky-i18n");
  const link = { type: "link" };
  const parts = interpolateNodes("Log in to {steamLink} and press B.", { steamLink: link as never });
  const children = parts.map((part) => (part as { props: { children: unknown } }).props.children);
  assert.deepEqual(children, ["Log in to ", link, " and press B."]);
  const untouched = interpolateNodes("{missing} stays", {});
  assert.deepEqual(untouched.map((part) => (part as { props: { children: unknown } }).props.children), ["{missing}", " stays"]);
});
