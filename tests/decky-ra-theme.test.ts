import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  getRaFocusStylesCss,
  RA_GAME_ICON_PRESTIGE_MOTION,
  raRecipes,
  raTheme,
} from "../src/platform/decky/ra-theme";
import { achievementCompanionQamTheme, getQamPassiveCardFocusStyle } from "../src/platform/decky/decky-qam-theme";

test("RA semantic rewards and completion states remain distinct", () => {
  assert.notEqual(raTheme.color.points, raTheme.color.retroPoints);
  assert.notEqual(raRecipes.gameAward.beaten.color, raRecipes.gameAward.mastered.color);
  assert.notEqual(raTheme.color.hardcore, raTheme.color.softcore);
  assert.notEqual(raRecipes.achievementState.locked.color, raRecipes.achievementState.unlocked.color);
});

test("RA beaten and mastered icons use the approved prestige motion settings", () => {
  assert.deepEqual(RA_GAME_ICON_PRESTIGE_MOTION, {
    circuitSeconds: 2.5,
    glowMultiplier: 2.5,
    sweepWidthMultiplier: 1.8,
  });

  const beaten = raRecipes.gameIcon.frame(40, "beaten");
  const mastered = raRecipes.gameIcon.frame(40, "mastered");
  assert.equal(beaten["--ac-ra-game-icon-sweep-width" as keyof typeof beaten], "4.5px");
  assert.equal(beaten["--ac-ra-game-icon-bloom-radius" as keyof typeof beaten], "5px");
  assert.match(String(beaten.boxShadow), /0 0 12\.5px/u);
  assert.match(String(mastered.boxShadow), /0 0 20px/u);

  const css = getRaFocusStylesCss();
  assert.match(css, /animation: ac-ra-game-icon-tail 2\.5s linear infinite/u);
  assert.match(css, /animation: ac-ra-game-icon-corner-catch 2\.5s linear infinite/u);
});
