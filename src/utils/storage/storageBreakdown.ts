import { getString, keys } from '../localStore';
import { STORAGE_KEYS } from '../storageKeys';
import { getBookList } from '../storage';
import { recordList } from './memoryCache';
import { decodeRecordKey } from './recordKeys';

/**
 * Разбивка объёма хранилища по ключам приложения.
 *
 * Зачем: индикатор показывал одну цифру («324 КБ»), и было неясно, что именно
 * её занимает — книга, черновик мастера или журнал вызовов API. Разбивка
 * отвечает на вопрос «что можно убрать».
 *
 * Почему ключи берутся из реестра, а не списком здесь: второй список ключей
 * разошёлся бы с настоящим, и в разбивке появлялись бы группы без данных.
 * Группировка ниже — это отображение, а не решение о хранении.
 *
 * Байты считаются той же формулой, что и общий объём (`utils/storage.ts` →
 * `cacheSizeBytes`): 1 символ JS ≈ 2 байта. Иначе сумма групп не сошлась бы с
 * индикатором, и автор справедливо не поверил бы обеим цифрам.
 */
type StorageGroupId = 'books' | 'drafts' | 'agents' | 'stats' | 'settings' | 'other';

interface StorageKeySize {
  key: string;
  bytes: number;
}

interface StorageGroup {
  id: StorageGroupId;
  label: string;
  bytes: number;
  /** Ключи группы — от большего к меньшему. */
  keys: StorageKeySize[];
}

const GROUP_LABELS: Record<StorageGroupId, string> = {
  books: 'Книги',
  drafts: 'Черновики мастера',
  agents: 'Агенты и промпты',
  stats: 'Статистика вызовов',
  settings: 'Настройки',
  other: 'Прочее',
};

/** Порядок показа: сначала то, что автор узнаёт, потом служебное. */
const GROUP_ORDER: StorageGroupId[] = ['books', 'drafts', 'agents', 'stats', 'settings', 'other'];

const SETTINGS_KEYS = new Set<string>([
  STORAGE_KEYS.settings,
  STORAGE_KEYS.apiKeys,
  STORAGE_KEYS.theme,
  STORAGE_KEYS.pipelines,
  STORAGE_KEYS.workspaceOnboarded,
  STORAGE_KEYS.apiKeyToastShown,
  STORAGE_KEYS.externalFavoriteChat,
  STORAGE_KEYS.lastBackupAt,
  STORAGE_KEYS.backupBaselineChapters,
  STORAGE_KEYS.library,
  STORAGE_KEYS.libraryViews,
  STORAGE_KEYS.libraryImportMode,
  STORAGE_KEYS.bookImportMode,
  STORAGE_KEYS.modelsCache,
  STORAGE_KEYS.volumeCounters,
  STORAGE_KEYS.editorPrefs,
  STORAGE_KEYS.chatCustomUrl,
  STORAGE_KEYS.chatBrowserProfiles,
  STORAGE_KEYS.generationPrefs,
  STORAGE_KEYS.notifyPrefs,
  STORAGE_KEYS.contextSections,
  STORAGE_KEYS.runPrefs,
  STORAGE_KEYS.updates,
  STORAGE_KEYS.uiDensity,
  STORAGE_KEYS.mirrorEnabled,
  STORAGE_KEYS.mirrorFolderLabel,
  STORAGE_KEYS.workspaceCopy,
]);

/** Байты записи: та же формула, что у общего объёма (`cacheSizeBytes`). */
export function keyBytes(key: string, value: string): number {
  return (key.length + value.length) * 2;
}

/**
 * Разбивка по группам. Книги делятся на готовые и черновики мастера по
 * `wizardDraft` в индексе: это единственный признак, который отличает черновик
 * от книги, и он уже есть в индексе.
 */
export function storageBreakdown(): StorageGroup[] {
  const draftIds = new Set(
    getBookList()
      .filter(meta => meta.wizardDraft)
      .map(meta => meta.id)
  );

  const groups = new Map<StorageGroupId, StorageKeySize[]>(
    GROUP_ORDER.map(id => [id, [] as StorageKeySize[]])
  );

  for (const key of keys()) {
    // Служебная запись хранилища — не данные приложения.
    if (key === STORAGE_KEYS.storageMeta) continue;
    const value = getString(key);
    if (value === null) continue;
    groups.get(groupForKey(key, draftIds))!.push({ key, bytes: keyBytes(key, value) });
  }

  // Нормализованные записи книги (главы, Библия, снимки, вложения) живут не в
  // KV-кэше, а в record-сторах. Без них сумма групп была меньше индикатора.
  for (const store of ['books', 'chapters', 'entities', 'snapshots', 'assets'] as const) {
    for (const entry of recordList(store)) {
      // Первая часть ключа записи — id книги: черновики мастера должны попасть
      // в свою группу, а не в «Книги».
      const bookId = decodeRecordKey(entry.key)[0] ?? '';
      groups
        .get(draftIds.has(bookId) ? 'drafts' : 'books')!
        .push({ key: `${store}/${entry.key}`, bytes: keyBytes(entry.key, entry.value) });
    }
  }

  return GROUP_ORDER.map(id => {
    const entries = (groups.get(id) ?? []).sort((a, b) => b.bytes - a.bytes);
    return {
      id,
      label: GROUP_LABELS[id],
      bytes: entries.reduce((sum, entry) => sum + entry.bytes, 0),
      keys: entries,
    };
  });
}

/** Группа ключа. Вынесена отдельно, чтобы правило читалось без чтения цикла. */
function groupForKey(key: string, draftIds: Set<string>): StorageGroupId {
  if (key === STORAGE_KEYS.booksIndex) return 'books';
  if (key === STORAGE_KEYS.agents) return 'agents';
  if (key === STORAGE_KEYS.apiStats) return 'stats';
  if (SETTINGS_KEYS.has(key)) return 'settings';
  if (key.startsWith(STORAGE_KEYS.bookPrefix)) {
    const id = key.slice(STORAGE_KEYS.bookPrefix.length);
    return draftIds.has(id) ? 'drafts' : 'books';
  }
  return 'other';
}
