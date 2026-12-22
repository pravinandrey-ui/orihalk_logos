/**
 * Подписи бэкендов хранения: одна карта на все плашки.
 *
 * Живёт в `utils/`, рядом с `mirrorIndex.ts`: это текстовая проекция состояния
 * зеркала, а не разметка. Отсюда же следует, что `StorageStatusBar.tsx`
 * экспортирует только компоненты (`react-refresh/only-export-components`), а
 * честность формулировок («папка недоступна в этом окружении») проверяется
 * тестом, а не собирается в JSX.
 */
import { formatClockTime, formatRelativeTime } from '../time';
import type {
  MirrorEnvFacts,
  MirrorSnapshot,
  MirrorState,
  MirrorSupport,
  RingHistory,
} from './mirrorIndex';

export const BACKEND_LABELS: Record<string, string> = {
  indexeddb: 'IndexedDB',
  localstorage: 'localStorage',
  filesystem: 'файловая система',
  memory: 'память сессии',
};

/** Тон строки статуса: спокойный, ожидание жеста/записи, сбой. */
type MirrorTone = 'ok' | 'pending' | 'error';

interface MirrorDiskTextInput {
  support: MirrorSupport;
  state: MirrorState;
  lastSyncedAt: number | null;
  folderLabel: string | null;
  hasFolder: boolean;
  needsPermission: boolean;
  /** Итог записи в папку в последний проход: `false` — папка есть, файл не лёг. */
  folderWritten?: boolean | null;
  /** В папке найдена более новая версия: запись пропущена, файл не перезаписан. */
  folderConflict?: boolean;
}

interface MirrorDiskText {
  text: string;
  tone: MirrorTone;
  /**
   * Куда именно легла копия и что это значит — текст раскрывашки
   * «Где лежит копия». Путь в Проводнике и путь в папке автора — разные вещи,
   * и без этой строки «OPFS» оставался словом из ниоткуда.
   */
  detail: string;
}

/** Раскрывашка «Где лежит копия»: один текст на все состояния. */
const COPY_LOCATION_DETAIL =
  'В браузере копия лежит в защищённом хранилище OPFS, файл orichalc-logos/<книга>/book.json — в Проводнике его не видно, его видит только приложение. В папке файл называется «Орихалк Логос/<Название> (<id>).json»; такие файлы открываются кнопкой «Восстановить из папки…» в Настройках → Сохранение и копии.';

/** Ветка подписи для папки автора: одно место на все её состояния. */
function folderStateText(
  folderLabel: string | null,
  needsPermission: boolean,
  folderWritten: boolean | null,
  folderConflict: boolean
): string {
  const name = folderLabel ?? 'без имени';
  if (folderConflict) {
    return `папка «${name}» — найдена более новая версия, файл не перезаписан: восстановите его вручную через «Загрузить или сохранить»`;
  }
  if (needsPermission) return `папка «${name}» — нужно разрешение`;
  if (folderWritten === false) return `папка «${name}» — файл не записан`;
  if (folderWritten === true) return `папка «${name}» — файл записан`;
  return `папка «${name}» — файл ещё не писался`;
}

/**
 * Строка «Сохранение рукописи». Одна функция на все состояния, чтобы плашка не
 * расходилась с реальностью.
 *
 * Два места названы **двумя частями строки**, потому что это два независимых
 * обещания: OPFS пишется всегда, папка автора — только если выбрана и разрешена.
 * Раньше они сливались в одно «Копия в браузере», и исчезнувшая папка читалась
 * как норма, а «ещё не записано» — как состояние папки.
 */
export function mirrorDiskLabel(input: MirrorDiskTextInput): MirrorDiskText {
  const {
    support,
    state,
    lastSyncedAt,
    folderLabel,
    hasFolder,
    needsPermission,
    folderWritten = null,
    folderConflict = false,
  } = input;

  if (!support.opfs) {
    return {
      text: 'Копии в браузере нет — хранилище недоступно',
      tone: 'error',
      detail: COPY_LOCATION_DETAIL,
    };
  }
  if (state === 'off') {
    return {
      text: 'Копия выключена в настройках',
      tone: 'pending',
      detail: COPY_LOCATION_DETAIL,
    };
  }

  const browserPart = lastSyncedAt
    ? `в браузере записано в ${formatClockTime(lastSyncedAt)}`
    : 'в браузере ещё не записано';

  // Папку можно выбрать не везде: в браузере без `showDirectoryPicker`, на
  // небезопасном адресе и внутри встроенного окна. Молчаливое отсутствие кнопки
  // читается как «сломалось», поэтому причина и следующий шаг названы прямо.
  const canPickFolder = support.directoryPicker;
  // Подпись без handle — не «папка не выбрана», а «выбор потерян»: браузер не
  // отдал сохранённый доступ (IndexedDB, приватное окно, чистка данных сайта).
  // Разница важна: в первом случае автор ничего не выбирал, во втором — выбирал.
  const lostFolder = !hasFolder && Boolean(folderLabel);
  const folderPart = !canPickFolder
    ? 'папка недоступна в этом окружении — выгрузите бэкап вручную: «Загрузить или сохранить»'
    : hasFolder
      ? folderStateText(folderLabel, needsPermission, folderWritten, folderConflict)
      : lostFolder
        ? `папка «${folderLabel}» — доступ потерян, выберите её снова`
        : 'папка не выбрана';

  /** Хвост про идущую запись: он временный и не заменяет обе части строки. */
  const suffix =
    state === 'writing' ? ' · записываю…' : state === 'error' ? ' · ошибка записи в браузере' : '';

  let tone: MirrorTone = lastSyncedAt ? 'ok' : 'pending';
  if (state === 'error' || (hasFolder && (folderWritten === false || folderConflict))) tone = 'error';
  if (state === 'writing' || needsPermission || lostFolder) tone = 'pending';

  return {
    text: `${browserPart} · ${folderPart}${suffix}`,
    tone,
    detail: COPY_LOCATION_DETAIL,
  };
}

/**
 * Папку открыли, но браузер не дал её запомнить (IndexedDB не пишет).
 *
 * Молчать об этом нельзя: до перезагрузки всё работает, после — папки нет, и
 * автор видит «папка не выбрана», не понимая, куда делся его выбор.
 */
export const FOLDER_NOT_REMEMBERED_TEXT =
  'Папка открыта, но браузер не дал её запомнить: после перезагрузки выберите её снова. Проверьте, что сайту разрешено хранить данные и окно не приватное.';

/**
 * Выбора папки в этом окружении нет вовсе.
 *
 * Это не сбой, а факт, но факт обязан называть себя: молчаливый `return` из
 * выбора папки читался как «кнопка сломалась».
 */
export const FOLDER_PICK_UNSUPPORTED_TEXT =
  'Выбрать папку здесь нельзя: этот браузер не умеет выбирать каталог (или адрес не защищён). Копия в браузере продолжает работать — выгрузить рукопись можно вручную: «Загрузить или сохранить».';

/**
 * Диалог папки не показался: браузер ответил `AbortError`, а автор ничего не
 * увидел.
 *
 * Так бывает не только «закрыл»: нефокусированный документ, скрытая вкладка и
 * открытые DevTools дают тот же `AbortError`, не показав диалог. Молчание здесь
 * и было главной ложью — автор нажимал, диалога не видел и считал, что кнопка
 * сломалась. Поэтому причина названа, и следующий шаг тоже.
 */
export const FOLDER_PICK_NOT_SHOWN_TEXT =
  'Браузер не показал диалог выбора папки: вернитесь в окно приложения и повторите — копия в браузере продолжает работать.';

/** Причина «диалог не показан» с уточнением, если вкладка была скрыта. */
export function folderPickNotShownText(hiddenTab: boolean): string {
  if (!hiddenTab) return FOLDER_PICK_NOT_SHOWN_TEXT;
  return `${FOLDER_PICK_NOT_SHOWN_TEXT} Вкладка была скрыта — откройте приложение в отдельной вкладке.`;
}

/** Браузер вернул `denied`: папка выбрана, но запись в неё запрещена. */
export const FOLDER_PERMISSION_DENIED_TEXT =
  'Браузер не дал доступ на запись в папку: разрешите его в настройках сайта и нажмите «Разрешить доступ» — без этого файл в папку не ложится. Копия в браузере продолжает работать.';

const BROWSER_NAMES: Record<MirrorEnvFacts['browser'], string> = {
  chromium: 'Chromium',
  firefox: 'Firefox',
  safari: 'Safari',
  unknown: 'браузер неизвестен',
};

/**
 * Строка фактов окружения для раскрывашки «Где лежит копия».
 *
 * Вопрос «почему папка не выбирается?» решается здесь одной строкой, а не
 * консолью: каждое условие выбора папки названо своим словом.
 */
export function mirrorEnvDetail(facts: MirrorEnvFacts): string {
  const flag = (value: boolean) => (value ? 'есть' : 'нет');
  const parts = [
    BROWSER_NAMES[facts.browser],
    facts.secureContext ? 'адрес защищён' : 'адрес не защищён',
    facts.embedded ? 'встроенное окно' : 'отдельное окно',
    `выбор папки: ${flag(facts.directoryPicker)}`,
    `копия в браузере: ${flag(facts.opfs)}`,
    `память папки: ${flag(facts.indexedDb)}`,
  ];
  return `окружение: ${parts.join(' · ')}`;
}

/**
 * Причина отказа выбора папки — инлайном под строкой состояния.
 *
 * Текст не уходит в журнал: это ответ на жест автора, и место ответа — там же,
 * где кнопка (`utils/dialogGuard.ts`: слой диалога показывает причину инлайном).
 */
export function folderPickErrorText(error: unknown): string {
  const name = (error as { name?: string })?.name ?? '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Браузер не разрешил выбрать папку: откройте приложение по https или в отдельном окне и попробуйте снова. Копия в браузере продолжает работать.';
  }
  if (name === 'InvalidStateError') {
    return 'Выбор папки недоступен внутри встроенного окна — откройте приложение в отдельной вкладке.';
  }
  return 'Не удалось выбрать папку. Попробуйте ещё раз — копия в браузере продолжает работать.';
}

/** Строка «История копий: N из 3 · последняя 3 минуты назад». */
export function ringHistoryLabel(ring: RingHistory, now = Date.now()): string {
  const head = `История копий: ${ring.entries.length} из ${ring.limit}`;
  if (!ring.lastAt) return head;
  return `${head} · последняя ${formatRelativeTime(ring.lastAt, now)}`;
}

/** Текст ошибки зеркала для `title` — без него «ошибка записи» бесполезна. */
export function mirrorErrorTitle(snapshot: MirrorSnapshot): string | undefined {
  return snapshot.state === 'error' && snapshot.error ? snapshot.error : undefined;
}
