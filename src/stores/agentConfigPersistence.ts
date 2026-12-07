/**
 * Хранение конфигов агентов **по наборам промптов**.
 *
 * Схема `v2`: `{ sets: { base: {...}, collection: {...}, darkFantasy: {...} }, __meta: {...} }`.
 * Плоская запись `v1` (все агенты в одном объекте) читается как набор `base`, а
 * остальные наборы материализуются из своих дефолтов. Поэтому правка базового
 * промпта не меняет сборник, а правка набора сборника не меняет книгу — это
 * свойство хранилища, а не договорённость.
 *
 * **Прунинг.** С 17 наборами писать полные конфиги всех наборов нельзя: это
 * сотни килобайт localStorage на каждое изменение, хотя пользователь обычно
 * правит один-два промпта. Поэтому в запись попадает только отличие от дефолтов
 * набора (`pruneSetConfigs`), а недостающие поля дочитывает `buildSetConfigs`.
 * Формат чтения прежний — схему не бампаем.
 *
 * Модуль вынесен из `useAgentStore.ts`: стору остаются экшены, а разбор чужого
 * JSON и миграция формы живут здесь и покрываются тестами без React.
 */
import {
  AgentConfig,
  AgentId,
  BUILT_IN_AGENT_IDS,
  META_AGENT_IDS,
  isResettableAgentId,
} from '../types/agent';
import {
  PROMPT_SET_IDS,
  PROMPT_SET_VERSIONS,
  getPromptSetDefaults,
  type PromptSetId,
} from '../agents/prompts/sets';
import { DEFAULT_PROMPTS_VERSION } from '../agents/prompts/version';
import { readVersioned, writeVersioned } from '../utils/localStore';
import { STORAGE_KEYS } from '../utils/storageKeys';
import { AGENTS_SCHEMA_VERSION } from '../utils/storageMigrations';
import { asNumber, asRecord, asString } from '../utils/jsonValue';

/** Конфиги агентов по наборам: у каждого набора свой полный комплект. */
export type AgentConfigsBySet = Record<PromptSetId, Record<AgentId, AgentConfig>>;

/** Идентификаторы агентов, которые существуют в любом наборе и сбрасываются. */
const RESETTABLE_AGENT_IDS: AgentId[] = [...BUILT_IN_AGENT_IDS, ...META_AGENT_IDS];

/** Поля конфига, которые не пишутся в патч: они восстанавливаются из набора. */
const NON_PATCHABLE_FIELDS = new Set(['id', 'builtIn', 'meta']);

/**
 * Пометка набора, которому принадлежит патч.
 *
 * Патч — это **разница с дефолтами своего набора**, поэтому применить его к
 * чужому набору нельзя: текст базового промпта заменил бы жанровый. Пометка
 * пишется только у непустого патча (пустой набор по-прежнему `{}`), а запись без
 * пометки (схема v2) читается как «свой набор» — старые данные не ломаются.
 */
const SET_MARKER = '__setId';

/**
 * Старые имена встроенных агентов: латинская скобка после русского имени.
 *
 * Схема v3 снимает такое имя из записи, и агент берёт новое из дефолтов набора
 * («Мастер прозы»). Имя, которое автор дал агенту сам, миграция не трогает:
 * сравнение идёт со старым каноном, а не «переименовать всё».
 */
const LEGACY_AGENT_NAMES: Record<string, string> = {
  outliner: 'Архитектор сюжета (Outliner)',
  writer: 'Мастер прозы (Writer)',
  entityExtractor: 'Хранитель мира (Entity Extractor)',
  continuityChecker: 'Контролер непрерывности (Continuity Checker)',
  betaReader: 'Бета-читатель (Beta Reader)',
  critic: 'Литературный критик (Critic)',
  editor: 'Стилистический редактор (Editor)',
  reviser: 'Мастер ревизии (Reviser)',
  styleSecretary: 'Секретарь стиля (Style Secretary)',
};

/**
 * Схема `v2 -> v3`: у встроенных агентов русское имя без латинской скобки.
 *
 * Меняется только поле `name` в сохранённом патче, и только если оно равно
 * старому канону: системный промпт, температура и свои имена остаются как есть.
 * Поле снимается целиком — тогда имя приходит из дефолтов набора, и запись
 * снова совпадает с прунингом. Шаг идемпотентен.
 */
export function migrateAgentNamesV2ToV3(data: unknown): Record<string, unknown> {
  const record = asRecord(data) ?? {};
  const sets = asRecord(record.sets);
  if (!sets) return record;

  const nextSets: Record<string, unknown> = {};
  for (const [setId, rawSet] of Object.entries(sets)) {
    const set = asRecord(rawSet);
    if (!set) {
      nextSets[setId] = rawSet;
      continue;
    }
    const nextSet: Record<string, unknown> = { ...set };
    for (const [agentId, legacyName] of Object.entries(LEGACY_AGENT_NAMES)) {
      const patch = asRecord(nextSet[agentId]);
      if (!patch || patch.name !== legacyName) continue;
      const { name: _name, ...rest } = patch;
      void _name;
      nextSet[agentId] = rest;
    }
    nextSets[setId] = nextSet;
  }
  return { ...record, sets: nextSets };
}

interface LoadedAgentSets {
  configsBySet: AgentConfigsBySet;
  /** Есть ли для набора более свежие дефолты, чем сохранённые промпты. */
  defaultsOutdatedBySet: Record<PromptSetId, boolean>;
  /**
   * Запись пришла со старой версией схемы и раскатана миграцией — её нужно
   * переписать, чтобы шаг не повторялся на каждом запуске.
   */
  schemaMigrated: boolean;
  /** Версия дефолтов, с которой сохранён набор. */
  versions: Record<PromptSetId, number>;
  /** Разовая нормализация лимитов токенов выполнена. */
  limitsNormalized: boolean;
  /** Промпт Outliner базового набора синхронизирован с текущими дефолтами. */
  outlinerPromptSynced: boolean;
}

/** Сохранённая правка агента: пишем формат сами, но проверяем, что это объект. */
function storedConfig(value: unknown): AgentConfig | null {
  const record = asRecord(value);
  return record ? (record as unknown as AgentConfig) : null;
}

/**
 * Прунинг набора: в запись попадает только отличие от дефолтов набора.
 *
 * Своих агентов набора пишем целиком — их нечем дочитать. Встроенные и
 * служебные хранятся патчем: неизменённые поля приходят из дефолтов набора, а
 * значит правка стандартного промпта доезжает до пользователя, у которого он не
 * тронут.
 */
export function pruneSetConfigs(
  configs: Record<AgentId, AgentConfig>,
  setId: PromptSetId
): Record<string, unknown> {
  const defaults = getPromptSetDefaults(setId);
  const result: Record<string, unknown> = {};

  for (const [id, config] of Object.entries(configs)) {
    if (!isResettableAgentId(id)) {
      result[id] = config;
      continue;
    }
    const fallback = defaults[id];
    if (!fallback) continue;

    const patch: Record<string, unknown> = {};
    for (const [field, value] of Object.entries(config)) {
      if (NON_PATCHABLE_FIELDS.has(field)) continue;
      if (value === (fallback as unknown as Record<string, unknown>)[field]) continue;
      patch[field] = value;
    }
    if (Object.keys(patch).length > 0) result[id] = patch;
  }

  // Пометка владельца патча: без неё `buildSetConfigs` не отличит чужую правку от
  // своей и перенесёт текст базового набора в жанровый.
  if (Object.keys(result).length > 0) result[SET_MARKER] = setId;
  return result;
}

/**
 * Собирает набор: дефолты набора + сохранённые правки + свои агенты набора.
 * Правки встроенных и служебных агентов сохраняют свои флаги (`builtIn`/`meta`),
 * свои агенты живут внутри своего набора.
 */
export function buildSetConfigs(
  stored: Record<string, unknown> | null,
  setId: PromptSetId
): Record<AgentId, AgentConfig> {
  const defaults = getPromptSetDefaults(setId);
  const result: Record<AgentId, AgentConfig> = { ...defaults };
  if (!stored) return result;

  // Патч принадлежит другому набору — не применяем: иначе правка базового
  // набора протекала бы в жанровый.
  const owner = asString(stored[SET_MARKER]);
  if (owner && owner !== setId) return result;

  for (const id of RESETTABLE_AGENT_IDS) {
    const patch = storedConfig(stored[id]);
    if (!patch) continue;
    const fallback = defaults[id];
    if (!fallback) continue;
    result[id] = {
      ...fallback,
      ...patch,
      id,
      builtIn: true,
      ...(fallback.meta ? { meta: true } : {}),
    };
  }

  for (const key of Object.keys(stored)) {
    if (key === '__meta' || key === 'sets') continue;
    if (isResettableAgentId(key)) continue;
    const patch = storedConfig(stored[key]);
    if (patch && typeof patch.systemPrompt === 'string') {
      result[key] = { ...patch, id: key, builtIn: false };
    }
  }

  return result;
}

/**
 * Миграция схемы `v1 -> v2`: плоская запись становится набором `base`, остальные
 * наборы разворачиваются из дефолтов. Идемпотентна: запись со `sets` возвращается
 * как есть.
 */
export function migrateAgentsV1ToV2(data: unknown): {
  sets: Record<string, unknown>;
  meta: Record<string, unknown>;
  migrated: boolean;
} {
  const record = asRecord(data) ?? {};
  const existingSets = asRecord(record.sets);
  const meta = asRecord(record.__meta) ?? {};
  if (existingSets) {
    return { sets: existingSets, meta, migrated: false };
  }
  const { __meta: _meta, ...flat } = record;
  void _meta;
  return { sets: { base: flat }, meta, migrated: true };
}

export function loadAgentSets(): LoadedAgentSets {
  // Новый конверт `{ version, data }` и прежняя плоская запись читаются
  // одинаково; данные никогда не удаляются при неудачном чтении.
  const read = readVersioned<unknown>({
    key: STORAGE_KEYS.agents,
    currentVersion: AGENTS_SCHEMA_VERSION,
    // v2 -> v3: имена встроенных агентов без латинской скобки (`name` — часть
    // продуктового текста, он же уходит в шаблон обёртки как `{{agentName}}`).
    migrations: { 2: migrateAgentNamesV2ToV3 },
  });
  const stored = read.data;
  // Записи нет — это чистая установка: дефолты уже на месте, ничего не пишем и
  // не показываем баннер обновления. Иначе первый запуск создавал бы запись
  // ради «нормализации», которой нечего нормализовать.
  const hasStored = asRecord(stored) !== null;
  const { sets, meta, migrated } = migrateAgentsV1ToV2(stored);

  const configsBySet = {} as AgentConfigsBySet;
  for (const setId of PROMPT_SET_IDS) {
    configsBySet[setId] = buildSetConfigs(asRecord(sets[setId]), setId);
  }

  // Разовая нормализация: у встроенных и служебных агентов снимаем ранее заданные
  // лимиты токенов — «без лимита» стало дефолтом. Делается для всех наборов.
  const limitsNormalized = !hasStored || meta.limitsUnlimited === true;
  if (!limitsNormalized) {
    for (const setId of PROMPT_SET_IDS) {
      const set = configsBySet[setId];
      for (const id of RESETTABLE_AGENT_IDS) {
        if (set[id]) set[id] = { ...set[id], maxTokens: undefined };
      }
    }
  }

  // Разовая синхронизация промпта Архитектора сюжета базового набора: без строки
  // «НАЗВАНИЕ: …» главы остаются без названий. Остальные наборы не трогаем — у
  // них свои тексты, и они не «устаревают» от правки базового промпта.
  const outlinerPromptVersion = asNumber(meta.outlinerPromptVersion, 0);
  const outlinerPromptSynced = !hasStored || outlinerPromptVersion >= DEFAULT_PROMPTS_VERSION;
  if (!outlinerPromptSynced) {
    const baseOutliner = getPromptSetDefaults('base').outliner;
    if (baseOutliner) configsBySet.base.outliner = { ...baseOutliner };
  }

  const setVersions = asRecord(meta.setVersions) ?? {};
  const versions = {} as Record<PromptSetId, number>;
  const defaultsOutdatedBySet = {} as Record<PromptSetId, boolean>;
  for (const setId of PROMPT_SET_IDS) {
    const storedVersion = asNumber(setVersions[setId], NaN);
    if (setId === 'base') {
      // Чистая установка = сохранённых промптов нет = они совпадают с дефолтами.
      versions.base = hasStored
        ? storedVersion || asNumber(meta.defaultsVersion, 0)
        : PROMPT_SET_VERSIONS.base;
    } else if (!hasStored || migrated || !Number.isFinite(storedVersion)) {
      // Набор появляется материализацией (миграция v1 -> v2, новый набор в
      // реестре): его тексты — текущие дефолты набора, иначе пользователь увидел
      // бы ложный баннер обновления.
      versions[setId] = PROMPT_SET_VERSIONS[setId];
    } else {
      versions[setId] = storedVersion;
    }
    defaultsOutdatedBySet[setId] = versions[setId] < PROMPT_SET_VERSIONS[setId];
  }

  return {
    configsBySet,
    defaultsOutdatedBySet,
    versions,
    limitsNormalized,
    outlinerPromptSynced,
    schemaMigrated: read.migrated,
  };
}

interface PersistAgentSetsOptions {
  /**
   * Разово закрепить в записи базового набора синхронизированный промпт
   * Архитектора сюжета.
   *
   * Синхронизация — это миграция данных, а не правка автора: прунинг снял бы
   * текст как «совпавший с дефолтом», и в записи не осталось бы следа того, что
   * шаг выполнен. Поэтому один раз он пишется явно, вместе с маркером версии.
   */
  keepSyncedOutliner?: boolean;
}

export function persistAgentSets(
  configsBySet: AgentConfigsBySet,
  versions: Record<PromptSetId, number>,
  options: PersistAgentSetsOptions = {}
): void {
  const sets: Record<string, unknown> = {};
  for (const setId of PROMPT_SET_IDS) {
    const pruned = pruneSetConfigs(configsBySet[setId], setId);
    sets[setId] = pruned;
  }
  if (options.keepSyncedOutliner) {
    const base = asRecord(sets.base) ?? {};
    const synced = configsBySet.base?.outliner?.systemPrompt;
    if (synced !== undefined) {
      base.outliner = { ...(asRecord(base.outliner) ?? {}), systemPrompt: synced };
      base[SET_MARKER] = 'base';
      sets.base = base;
    }
  }
  writeVersioned(STORAGE_KEYS.agents, AGENTS_SCHEMA_VERSION, {
    sets,
    __meta: {
      setVersions: versions,
      defaultsVersion: versions.base,
      limitsUnlimited: true,
      outlinerPromptVersion: DEFAULT_PROMPTS_VERSION,
    },
  });
}
