import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

test("Steam achievement queries for shortcuts are answered from the RA model", () => {
  const script = String.raw`
    import assert from "node:assert/strict";
    import { mock } from "node:test";

    const steamQueryFn = async () => "steam";
    const invalidations = [];
    const client = {
      getQueryCache() { return {}; },
      defaultQueryOptions(options) { return { ...options, defaulted: true }; },
      invalidateQueries(filters) { invalidations.push(filters); return Promise.resolve(); },
    };
    const originalDefaultQueryOptions = client.defaultQueryOptions;

    mock.module("@decky/ui", {
      exports: {
        findAllModules: (filter) => [{ client }].filter(filter),
        afterPatch(target, name, handler) {
          const original = target[name];
          target[name] = function (...args) { return handler.call(this, args, original.apply(this, args)); };
          return { unpatch() { target[name] = original; } };
        },
      },
    });

    const { createNativeSteamAchievementQueryBridge } = await import("./src/platform/decky/decky-native-steam-achievement-queries.ts");
    const unlocked = {
      strID: "ra:1", strName: "Won", strDescription: "Win", bHidden: false, bAchieved: true, rtUnlocked: 1700000000,
      strImage: "https://media.retroachievements.org/Badge/111.png", flAchieved: 42,
      flMinProgress: 0, flCurrentProgress: 1, flMaxProgress: 1,
    };
    const locked = {
      ...unlocked, strID: "ra:2", strName: "Lost", bAchieved: false, rtUnlocked: 0,
      strImage: "https://media.retroachievements.org/Badge/222_lock.png", flAchieved: 5,
    };
    const model = { nAchieved: 1, nTotal: 2, vecHighlight: [unlocked], vecAchievedHidden: [], vecUnachieved: [locked] };
    const bridge = createNativeSteamAchievementQueryBridge({
      isShortcutAppId: (appId) => appId === 3089281141,
      getModel: (appId) => appId === 3089281141 ? model : undefined,
    });
    bridge.install();

    const options = (key) => client.defaultQueryOptions({ queryKey: key, queryFn: steamQueryFn });

    const steamApp = options(["achievements", 570, "schema"]);
    assert.equal(steamApp.queryFn, steamQueryFn);
    assert.equal(options(["achievements", 3089281141, "summary", "x"]).queryFn, steamQueryFn);

    const schemaOptions = options(["achievements", 3089281141, "schema"]);
    assert.equal(schemaOptions.defaulted, true);
    assert.equal(schemaOptions.staleTime, Infinity);
    const schema = await schemaOptions.queryFn();
    assert.equal(schema.groups.length, 1);
    assert.equal(schema.groups[0].id, 0);
    assert.deepEqual(schema.groups[0].achievements.map((a) => [a.internal_key, a.api_name, a.icon_achieved, a.icon_unachieved]), [
      [1, "ra:1", "https://media.retroachievements.org/Badge/111.png", "https://media.retroachievements.org/Badge/111_lock.png"],
      [2, "ra:2", "https://media.retroachievements.org/Badge/222.png", "https://media.retroachievements.org/Badge/222_lock.png"],
    ]);

    // The December 2026 client asks for the same schema under "schema_v2".
    const schemaV2Options = options(["achievements", 3089281141, "schema_v2"]);
    assert.equal(schemaV2Options.staleTime, Infinity);
    assert.deepEqual(await schemaV2Options.queryFn(), schema);
    assert.equal(options(["achievements", 570, "schema_v2"]).queryFn, steamQueryFn);

    // Steam's select prefixes icons with its CDN path; the RetroAchievements URLs must survive it.
    const steamSelect = (data) => ({
      ...data,
      groups: data.groups.map((group) => ({
        ...group,
        name: "Base game",
        achievements: group.achievements.map((a) => ({ ...a, icon_achieved: "https://cdn/apps/1/" + a.icon_achieved })),
      })),
    });
    const selectOptions = client.defaultQueryOptions({ queryKey: ["achievements", 3089281141, "schema_v2"], queryFn: steamQueryFn, select: steamSelect });
    const selected = selectOptions.select(await selectOptions.queryFn());
    assert.equal(selected.groups[0].name, "Base game");
    assert.equal(selected.groups[0].achievements[0].icon_achieved, "https://media.retroachievements.org/Badge/111.png");
    assert.equal(selected.groups[0].achievements[0].icon_unachieved, "https://media.retroachievements.org/Badge/111_lock.png");
    assert.equal(client.defaultQueryOptions({ queryKey: ["achievements", 3089281141, "schema_v2"], select: steamSelect }).select, selectOptions.select);
    assert.equal(client.defaultQueryOptions({ queryKey: ["achievements", 570, "schema_v2"], select: steamSelect }).select, steamSelect);

    const percentages = await options(["achievements", 3089281141, "globalpercentages"]).queryFn();
    assert.deepEqual(percentages, { percentages: { 1: 42, 2: 5 } });

    const user = await options(["achievements", 3089281141, "user_achievements", "7656"]).queryFn();
    assert.equal(user.steamid, "7656");
    assert.equal(user.achievements[1].unlocked, true);
    assert.equal(user.achievements[1].unlock_time, 1700000000);
    assert.equal(user.achievements[2].unlocked, false);
    assert.equal(user.groups[0].is_achievable, true);
    assert.equal(user.groups[0].is_completed, false);
    assert.equal(user.groups[0].completed_achievements, 1);

    bridge.sync(3089281141, model);
    bridge.sync(3089281141, model);
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(invalidations.length, 1);
    assert.equal(invalidations[0].predicate({ queryKey: ["achievements", 3089281141, "schema"] }), true);
    assert.equal(invalidations[0].predicate({ queryKey: ["achievements", 3089281141, "schema_v2"] }), true);
    assert.equal(invalidations[0].predicate({ queryKey: ["achievements", 570, "schema"] }), false);

    bridge.remove();
    assert.equal(client.defaultQueryOptions, originalDefaultQueryOptions);
  `;

  const result = spawnSync(
    process.execPath,
    ["--experimental-test-module-mocks", "--import", "tsx", "--input-type=module", "-e", script],
    { cwd: process.cwd(), encoding: "utf8", timeout: 30_000 },
  );
  assert.equal(result.status, 0, [result.stdout, result.stderr].filter(Boolean).join("\n"));
});
