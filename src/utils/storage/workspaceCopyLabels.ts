/**
 * Тексты карточки «Копия всего пространства» — одна функция на все состояния.
 *
 * Зачем отдельный модуль: карточка раньше объясняла состояние словами по месту,
 * и эти слова расходились с фактами — «этот браузер не даёт выбрать папку» при
 * живом системном диалоге десктопа. Десктопной сборки больше нет, канал папки
 * один (`showDirectoryPicker`), поэтому честность формулировок проверяется
 * юнит-тестом (`utils/__tests__/workspaceCopyLabels.test.ts`), а не глазами: тот
 * же приём, что у `mirrorLabels.ts`. Компонент только рендерит `{ tone, text }`.
 *
 * Второй ответ функции — `runnable`: «тумблер вообще что-то делает». В браузере
 * без `showDirectoryPicker` включать тумблер нечего, поэтому он выключен и
 * **называет причину**: включать то, что ничего не делает, нельзя.
 */
import { formatClockTime, formatIsoDate } from '../time';
import { countLabel } from '../pluralize';
import { dayStamp, workspaceCopyName } from '../workspaceCopies';
import type { MirrorSupport } from './mirrorIndex';

/** Тон строки состояния: спокойный, предупреждающий, успех. */
type WorkspaceCopyTone = 'muted' | 'warning' | 'success';

/** Состояние копии; `kind` — единственный ответ на «что происходит». */
export type WorkspaceCopyKind =
  | 'unsupported'
  | 'no-folder'
  | 'no-permission'
  | 'idle'
  | 'saving'
  | 'saved'
  | 'error';

export interface WorkspaceCopyStatus {
  kind: WorkspaceCopyKind;
  /** Момент последней суточной копии. */
  at: number | null;
  error: string | null;
}

interface WorkspaceCopyLabelInput {
  /** Возможности окружения: браузер без выбора папки или десктопная сборка. */
  support: MirrorSupport;
  /** Тумблер «Хранить суточную копию в папке». */
  enabled: boolean;
  status: WorkspaceCopyStatus;
  /** Уже лежащие в папке копии — для строки «N из keep». */
  copies: readonly unknown[];
  /** Сколько копий держим. */
  keep: number;
}

interface WorkspaceCopyLabel {
  tone: WorkspaceCopyTone;
  text: string;
  /** `false` — тумблер ничего не запустит: его место занимает причина. */
  runnable: boolean;
  /**
   * Куда идти дальше, если копию сейчас не снять. Пустая строка — подсказка не
   * нужна (копия снята или снимается).
   */
  hint: string;
}

/** Текст копии в папку для текущего состояния. */
export function workspaceCopyLabel(
  input: WorkspaceCopyLabelInput,
  now: number = Date.now()
): WorkspaceCopyLabel {
  const { support, enabled, status, copies, keep } = input;

  if (!enabled) {
    return {
      tone: 'muted',
      text: 'Копия в папку выключена. Включите тумблер — и она будет сниматься сама, один файл в сутки.',
      runnable: true,
      hint: '',
    };
  }

  // Браузер без `showDirectoryPicker`: браузеров по именам не называем — почему
  // именно здесь нет API, автору всё равно не исправить, а ручной путь есть.
  if (!support.directoryPicker || status.kind === 'unsupported') {

    return {
      tone: 'warning',
      text: 'Этот браузер не даёт выбрать папку — суточная копия не создаётся. Полный бэкап можно выгрузить вручную: «Сохранение и копии» → «Загрузить или сохранить».',
      runnable: false,
      hint: 'Копия рукописи в браузере (OPFS) продолжает работать.',
    };
  }

  switch (status.kind) {
    case 'no-folder':
      return {
        tone: 'warning',
        text: 'Папка не выбрана. Выберите её в «Книгах» → «Сохранение и копии» — копия ляжет в подпапку «Пространство».',
        runnable: true,
        hint: '',
      };
    case 'no-permission':
      return {
        tone: 'warning',
        text: 'Браузер ждёт разрешения на папку — разрешите доступ в «Книгах» → «Сохранение и копии».',
        runnable: true,
        hint: '',
      };
    case 'saving':
      return { tone: 'muted', text: 'Пишем копию пространства…', runnable: true, hint: '' };
    case 'error':
      return {
        tone: 'warning',
        text: `Не удалось записать копию: ${status.error ?? 'неизвестная ошибка'}`,
        runnable: true,
        hint: '',
      };
    case 'saved': {
      const at = status.at;
      const day =
        at === null
          ? ''
          : workspaceCopyName(at) === workspaceCopyName(now)
            ? `сегодня в ${formatClockTime(at)}`
            : formatIsoDate(dayStamp(at));
      return {
        tone: 'success',
        text: `Последняя копия — ${day}. В папке ${countLabel(copies.length, ['копия', 'копии', 'копий'])} из ${keep}.`,
        runnable: true,
        hint: '',
      };
    }
    default:
      return {
        tone: 'muted',
        text: 'Копий пока нет. Нажмите «Сохранить сейчас» — дальше копия будет появляться сама.',
        runnable: true,
        hint: '',
      };
  }
}
