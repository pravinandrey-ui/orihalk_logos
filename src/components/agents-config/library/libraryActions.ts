import {
  BookOpen,
  Copy,
  EyeOff,
  Flame,
  PencilLine,
  RotateCcw,
  Trash2,
  Wand2,
  type LucideIcon,
} from 'lucide-react';

/**
 * Реестр действий **записи** Библиотеки: данные, а не разметка.
 *
 * Почему отдельный модуль: одна и та же кнопка («Обогатить через ИИ») живёт в
 * трёх под-вкладках, и разъехавшиеся подписи/подсказки/тона читались как разные
 * действия. Здесь один словарь: `LIBRARY_ROW_ACTIONS` (иконка, подпись, подсказка,
 * тон) и `LIBRARY_ACTION_ORDER` (жёсткий порядок кнопок).
 *
 * Действия живут **в панели описания** (`LibraryDetailActions`), а не в строке:
 * строка несёт только опознание записи, панель — то, что с ней можно сделать.
 * Так у действия есть подпись, а на телефоне (панель раскрывается под строкой)
 * оно доступно обычным тапом. `expand` из реестра убран: операторы всегда в
 * панели, разворачивать строку нечего. Имя `LIBRARY_ROW_ACTIONS` оставлено как
 * ключ реестра — это один словарь на все три под-вкладки.
 */

export type LibraryRowActionId =
  | 'apply'
  | 'copy'
  | 'enrich'
  | 'edit'
  | 'reset'
  | 'popular'
  | 'hide'
  | 'delete';

/** Тон действия: обычное, акцентное, предупреждающее и разрушающее. */
type ActionTone = 'default' | 'primary' | 'warning' | 'danger';

export const LIBRARY_ROW_ACTIONS: Record<
  LibraryRowActionId,
  { icon: LucideIcon; label: string; hint: string; tone: ActionTone }
> = {
  apply: {
    icon: BookOpen,
    label: 'Применить к книге',
    hint: 'Заменить стиль книги этим шаблоном',
    tone: 'primary',
  },
  copy: {
    icon: Copy,
    label: 'Создать копию',
    hint: 'Получить свою копию шаблона — каталог не меняется',
    tone: 'default',
  },
  enrich: {
    icon: Wand2,
    label: 'Обогатить через ИИ',
    hint: 'Дополнить запись через мастер импорта',
    tone: 'primary',
  },
  edit: {
    icon: PencilLine,
    label: 'Изменить',
    hint: 'Открыть правку записи',
    tone: 'primary',
  },
  reset: {
    icon: RotateCcw,
    label: 'Сбросить правки',
    hint: 'Вернуть исходную запись каталога',
    tone: 'warning',
  },
  popular: {
    icon: Flame,
    label: 'В полку «Популярные»',
    hint: 'Первая полка чипов в пикере жанров книги',
    tone: 'warning',
  },
  hide: {
    icon: EyeOff,
    label: 'Скрыть',
    hint: 'Убрать из каталога, не удаляя запись',
    tone: 'default',
  },
  delete: {
    icon: Trash2,
    label: 'Удалить',
    hint: 'Удалить запись из вашей Библиотеки',
    tone: 'danger',
  },
};

/** Жёсткий порядок действий: один и тот же во всех трёх под-вкладках. */
export const LIBRARY_ACTION_ORDER: LibraryRowActionId[] = [
  'apply',
  'copy',
  'enrich',
  'edit',
  'reset',
  'popular',
  'hide',
  'delete',
];

export const TONE_CLASS: Record<ActionTone, string> = {
  default: 'text-muted-foreground hover:text-zinc-700 dark:hover:text-zinc-200',
  primary: 'text-muted-foreground hover:text-primary',
  warning: 'text-muted-foreground hover:text-warning',
  danger: 'text-muted-foreground hover:text-danger',
};

export interface LibraryRowAction {
  id: LibraryRowActionId;
  onClick: () => void;
  /** `data-testid` кнопки — контракт для тестов, поэтому задаётся снаружи. */
  testId?: string;
  /** Подпись, если она зависит от состояния («Скрыть» / «Показать»). */
  label?: string;
  /** Иконка, если она зависит от состояния (`Eye` / `EyeOff`). */
  icon?: LucideIcon;
  /** Тумблер: `aria-pressed` для «Популярных» и скрытия. */
  pressed?: boolean;
  /** Дополнительные классы иконки. */
  iconClassName?: string;
  /**
   * Действие сейчас недоступно (например, «Применить к книге» без открытой
   * книги). Кнопка выключается, а причина уходит в подсказку: молчаливая
   * неактивная кнопка читалась бы как поломка.
   */
  disabled?: boolean;
  /** Причина недоступности — заменяет штатную подсказку действия. */
  hint?: string;
}
