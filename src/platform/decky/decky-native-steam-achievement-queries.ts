// Steam's game page (since the November 2026 client) reads achievements through React Query:
// ["achievements", appid, "schema"] (renamed "schema_v2" in the December 2026 client, same data),
// [..., "globalpercentages"] and [..., "user_achievements",
// steamid]. Their fetchers call Steam's achievement service, which knows nothing about non-Steam
// shortcuts, so for a shortcut the queries are answered from the RetroAchievements model instead.
import { afterPatch, findAllModules, type Patch } from "@decky/ui";
import { lockedBadgeImageUrl, type NativeSteamAchievement, type NativeSteamAchievements } from "./decky-native-steam-achievement-conversion";

const BASE_GROUP_ID = 0;
const SCHEMA_QUERY_KINDS = new Set(["schema", "schema_v2"]);
const ACHIEVEMENT_QUERY_KINDS = new Set([...SCHEMA_QUERY_KINDS, "globalpercentages", "user_achievements"]);

interface SteamQuery {
  readonly queryKey?: readonly unknown[];
  readonly select?: unknown;
}

interface SchemaAchievementIcons {
  readonly internal_key?: unknown;
  readonly icon_achieved?: unknown;
  readonly icon_unachieved?: unknown;
}

interface SchemaGroups<T> {
  readonly groups?: readonly { readonly achievements?: readonly T[] }[];
}

// Steam's schema select prefixes every icon with its own CDN path, which breaks the full
// RetroAchievements URLs the schema carries. Run it, then put the original icons back.
const iconPreservingSelects = new WeakMap<(data: unknown) => unknown, (data: unknown) => unknown>();

function preserveSchemaIcons(select: (data: unknown) => unknown): (data: unknown) => unknown {
  let wrapped = iconPreservingSelects.get(select);
  if (wrapped === undefined) {
    wrapped = (data: unknown) => {
      const selected = select(data);
      const icons = new Map<unknown, SchemaAchievementIcons>();
      for (const group of (data as SchemaGroups<SchemaAchievementIcons> | undefined)?.groups ?? []) {
        for (const achievement of group.achievements ?? []) icons.set(achievement.internal_key, achievement);
      }
      if (typeof selected !== "object" || selected === null || icons.size === 0) return selected;
      const result = selected as SchemaGroups<SchemaAchievementIcons>;
      return {
        ...result,
        groups: result.groups?.map((group) => ({
          ...group,
          achievements: group.achievements?.map((achievement) => {
            const original = icons.get(achievement.internal_key);
            return original === undefined
              ? achievement
              : { ...achievement, icon_achieved: original.icon_achieved, icon_unachieved: original.icon_unachieved };
          }),
        })),
      };
    };
    iconPreservingSelects.set(select, wrapped);
  }
  return wrapped;
}

interface SteamQueryClient {
  getQueryCache(): unknown;
  defaultQueryOptions(options: unknown): unknown;
  invalidateQueries(filters: { predicate: (query: SteamQuery) => boolean }): Promise<void>;
}

function isSteamQueryClient(value: unknown): value is SteamQueryClient {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate["getQueryCache"] === "function"
    && typeof candidate["defaultQueryOptions"] === "function"
    && typeof candidate["invalidateQueries"] === "function";
}

function findSteamQueryClients(): SteamQueryClient[] {
  const clients = new Set<SteamQueryClient>();
  for (const module of findAllModules((exports: unknown) => {
    if (typeof exports !== "object" || exports === null) return false;
    try {
      return isSteamQueryClient(exports) || Object.values(exports).some(isSteamQueryClient);
    } catch {
      return false;
    }
  })) {
    if (isSteamQueryClient(module)) {
      clients.add(module);
      continue;
    }
    for (const value of Object.values(module as object)) {
      if (isSteamQueryClient(value)) clients.add(value);
    }
  }
  return [...clients];
}

function shortcutAchievementQuery(queryKey: unknown): { appId: number; kind: string; steamId: string } | undefined {
  if (!Array.isArray(queryKey) || queryKey[0] !== "achievements") return undefined;
  const appId = Number(queryKey[1]);
  const kind = queryKey[2];
  if (!Number.isInteger(appId) || appId <= 0 || typeof kind !== "string" || !ACHIEVEMENT_QUERY_KINDS.has(kind)) return undefined;
  return { appId, kind, steamId: typeof queryKey[3] === "string" ? queryKey[3] : "" };
}

function unlockedBadgeImageUrl(url: string): string {
  return url.replace(/_lock\.png(?=$|[?#])/u, ".png");
}

function orderedAchievements(model: NativeSteamAchievements): readonly NativeSteamAchievement[] {
  return [...model.vecHighlight, ...model.vecAchievedHidden, ...model.vecUnachieved];
}

// Internal keys are positional; the same model always yields the same keys for all three queries.
function schemaData(appId: number, model: NativeSteamAchievements | undefined): unknown {
  const achievements = (model === undefined ? [] : orderedAchievements(model)).map((achievement, index) => ({
    internal_key: index + 1,
    api_name: achievement.strID,
    name: achievement.strName,
    description: achievement.strDescription,
    hidden: achievement.bHidden,
    archived: false,
    icon_achieved: unlockedBadgeImageUrl(achievement.strImage),
    icon_unachieved: lockedBadgeImageUrl(achievement.strImage),
    groupid: BASE_GROUP_ID,
  }));
  return {
    appid: appId,
    language: "",
    groups: achievements.length === 0
      ? []
      : [{ id: BASE_GROUP_ID, archived: false, developeronly: false, ispublic: true, dlcappid: 0, order: -1, achievements }],
    schema_hash: 0,
    schema_version: 0,
  };
}

function percentagesData(model: NativeSteamAchievements | undefined): unknown {
  const percentages: Record<number, number> = {};
  if (model !== undefined) {
    orderedAchievements(model).forEach((achievement, index) => {
      percentages[index + 1] = achievement.flAchieved;
    });
  }
  return { percentages };
}

function userAchievementsData(appId: number, steamId: string, model: NativeSteamAchievements | undefined): unknown {
  const achievements: Record<number, unknown> = {};
  let latestUnlock = 0;
  const rows = model === undefined ? [] : orderedAchievements(model);
  rows.forEach((achievement, index) => {
    achievements[index + 1] = {
      internal_key: index + 1,
      unlocked: achievement.bAchieved,
      unlock_time: achievement.rtUnlocked,
      progress: undefined,
    };
    if (achievement.bAchieved) latestUnlock = Math.max(latestUnlock, achievement.rtUnlocked);
  });
  const completed = model !== undefined && model.nTotal > 0 && model.nAchieved === model.nTotal;
  return {
    appid: appId,
    steamid: steamId,
    achievements,
    groups: rows.length === 0
      ? {}
      : {
          [BASE_GROUP_ID]: {
            groupid: BASE_GROUP_ID,
            is_achievable: true,
            completed_achievements: model?.nAchieved ?? 0,
            is_completed: completed,
            time_completed: completed && latestUnlock > 0 ? latestUnlock : undefined,
          },
        },
    schema_hash: 0,
  };
}

export interface NativeSteamAchievementQueryBridge {
  /** Patches any Steam query client not yet patched; cheap to call repeatedly. */
  install(): void;
  /** Refetches a shortcut's achievement queries once its model changed. */
  sync(appId: number, model: NativeSteamAchievements | undefined): void;
  remove(): void;
}

export function createNativeSteamAchievementQueryBridge(options: {
  readonly isShortcutAppId: (appId: number) => boolean;
  readonly getModel: (appId: number) => NativeSteamAchievements | undefined;
}): NativeSteamAchievementQueryBridge {
  const patches: Patch[] = [];
  const clients: SteamQueryClient[] = [];
  const syncedModels = new Map<number, NativeSteamAchievements | undefined>();
  // Searching every webpack module is costly; retry at most this often until a client is found.
  const SEARCH_INTERVAL_MS = 5000;
  let lastSearchAt: number | undefined;

  function answer(query: { appId: number; kind: string; steamId: string }): unknown {
    const model = options.getModel(query.appId);
    if (SCHEMA_QUERY_KINDS.has(query.kind)) return schemaData(query.appId, model);
    if (query.kind === "globalpercentages") return percentagesData(model);
    return userAchievementsData(query.appId, query.steamId, model);
  }

  function install(): void {
    if (clients.length > 0) return;
    const now = Date.now();
    if (lastSearchAt !== undefined && now - lastSearchAt < SEARCH_INTERVAL_MS) return;
    lastSearchAt = now;
    const found = findSteamQueryClients();
    console.info(`[Rcheevo Bridge] achievement query clients found: ${String(found.length)}`);
    for (const client of found) {
      if (clients.includes(client)) continue;
      clients.push(client);
      patches.push(afterPatch(client, "defaultQueryOptions", (_args: unknown[], defaulted: unknown) => {
        if (typeof defaulted !== "object" || defaulted === null) return defaulted;
        const query = shortcutAchievementQuery((defaulted as SteamQuery).queryKey);
        if (query === undefined || !options.isShortcutAppId(query.appId)) return defaulted;
        const select = (defaulted as SteamQuery).select;
        return {
          ...defaulted,
          queryFn: async () => answer(query),
          retry: false,
          staleTime: Infinity,
          ...(SCHEMA_QUERY_KINDS.has(query.kind) && typeof select === "function"
            ? { select: preserveSchemaIcons(select as (data: unknown) => unknown) }
            : {}),
        };
      }));
    }
  }

  function sync(appId: number, model: NativeSteamAchievements | undefined): void {
    if (syncedModels.has(appId) && syncedModels.get(appId) === model) return;
    syncedModels.set(appId, model);
    // Called during render; the refetch must not update observers synchronously.
    setTimeout(() => {
      for (const client of clients) {
        void client.invalidateQueries({
          predicate: (query) => shortcutAchievementQuery(query.queryKey)?.appId === appId,
        }).catch(() => undefined);
      }
    }, 0);
  }

  function remove(): void {
    for (const patch of patches.splice(0)) patch.unpatch();
    clients.splice(0);
    syncedModels.clear();
    lastSearchAt = undefined;
  }

  return { install, sync, remove };
}
