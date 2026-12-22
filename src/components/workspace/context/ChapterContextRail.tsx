import React from 'react';
import { cn } from '@/lib/utils';
import type { ContextSectionId, ContextSectionMeta } from '../../../data/contextSections';
import { CONTEXT_SECTION_ICONS } from './sectionIcons';
import { RAIL_IDLE_BORDER, RAIL_SELECTED_CLASS } from '../../ui/selection';
import { PANEL_RAIL, RAIL_BTN, RAIL_ROW } from '../workspaceChrome';

interface ChapterContextRailProps {
  /** Видимые сейчас разделы (в порядке значков). */
  sections: ContextSectionMeta[];
  active: ContextSectionId | null;
  /** Прирост изменений по разделам: `undefined` — нечего показывать. */
  badges: Partial<Record<ContextSectionId, number>>;
  /** Короткая подсказка раздела (что внутри) — вторая строка `title`. */
  notes?: Partial<Record<ContextSectionId, string>>;
  onSelect: (id: ContextSectionId) => void;
  /**
   * `vertical` — колонка значков у правой кромки (широкий экран),
   * `horizontal` — полоса значков над содержимым (лист на узком экране).
   */
  orientation?: 'vertical' | 'horizontal';
}

/**
 * Значок раздела со счётчиком изменений.
 *
 * Три состояния, один язык: покой — прозрачная рамка и тихий цвет; прирост —
 * «тёплая» подложка `warning`; активный раздел — нейтральная поверхность и
 * акцентная рамка (`ui/selection.ts`). У активного раздела счётчика нет: он уже
 * просмотрен, и цифра поверх собственного содержимого спорила с ним.
 *
 * **Одно действие, два имени.** Нажатие на неактивный значок открывает раздел, на
 * активный — сворачивает его. Крестика «Закрыть раздел» в полосе больше нет,
 * поэтому намерение объявлено словами: `aria-label` и `title` у активного значка
 * начинаются с «Свернуть раздел».
 */
const RailButton: React.FC<{
  section: ContextSectionMeta;
  active: boolean;
  badge: number;
  note?: string;
  onSelect: () => void;
}> = ({ section, active, badge, note, onSelect }) => {
  const Icon = CONTEXT_SECTION_ICONS[section.id];
  const action = active ? 'Свернуть раздел' : 'Открыть раздел';
  const label = `${action}: ${section.label}`;
  const title = note ? `${label} · ${note}` : label;
  return (
    <button
      type="button"
      onClick={onSelect}
      title={title}
      aria-label={label}
      aria-pressed={active}
      data-testid={`context-rail-${section.id}`}
      className={cn(
        'relative flex shrink-0 items-center justify-center rounded-xl transition-colors',
        RAIL_BTN,
        active
          ? RAIL_SELECTED_CLASS
          : cn(
              RAIL_IDLE_BORDER,
              badge > 0
                ? 'bg-warning/10 text-warning hover:bg-warning/15 dark:bg-warning/15'
                : 'text-muted-foreground hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100'
            )
      )}
    >
      <Icon className="h-4 w-4" />
      {badge > 0 && !active && (
        <span
          data-testid={`context-rail-badge-${section.id}`}
          className={cn(
            // Счётчик — единственная «тёплая» точка интерфейса: он говорит
            // «здесь появилось новое», а не «здесь ошибка». Текст — парный
            // `warning-foreground`: белый на `--warning` (64% светлоты) в тёмной
            // теме не читался.
            'absolute -right-0.5 -top-0.5 h-4 min-w-4 rounded-full px-1 text-center text-2xs font-bold leading-4 tabular-nums',
            'bg-warning text-warning-foreground'
          )}
        >
          {badge > 9 ? '9+' : badge}
        </span>
      )}
    </button>
  );
};

/**
 * Полоса значков правой области — единственная навигация по контексту главы.
 *
 * Раньше здесь был «слайд-бар» с вкладками «Глава»/«Библия» и стопкой
 * сворачиваемых секций: в узком окне это была лента, в которой тонул план.
 * Теперь справа узкая полоса значков, а содержимое открывается **одним**
 * разделом — плата за это одна: одновременно читается одна тема.
 *
 * Счётчик на значке — не «непрочитанные сообщения», а прирост содержимого:
 * появились идеи после генерации, приехали замечания стиля, план пополнился
 * ориентирами. Открытый раздел счётчик не носит (см. `useContextBadges`).
 *
 * Геометрии своих чисел у полосы нет: 36 — значок раздела (`RAIL_BTN`), 48 —
 * высота горизонтальной полосы листа (`RAIL_ROW`), 56 — ширина колонки
 * (`PANEL_RAIL`). Действий в полосе нет: «Граф сюжета» и «Иллюстрации главы»
 * живут в меню «…» строки рабочей зоны.
 *
 * **Верхней клетки-шапки больше нет.** Раньше первый ярус полосы занимала
 * клетка 48px с крестиком: она держала общую линию с шапками колонок. Строка
 * действий теперь идёт над всеми колонками во всю ширину окна, крестик убран, а
 * значок сворачивает раздел повторным нажатием — полоса начинается сразу под
 * строкой действий, без пустой заглушки. На закрытой полосе первый значок стоит
 * сверху; с открытым разделом — рядом с его заголовком.
 *
 * Полоса не исчезает: это единственная навигация по контексту главы и её же
 * вход. Свернуть раздел можно только повторным нажатием, полоса остаётся —
 * ровно как сворачивание дерева глав оставляет рейл с номерами.
 */
export const ChapterContextRail: React.FC<ChapterContextRailProps> = ({
  sections,
  active,
  badges,
  notes,
  onSelect,
  orientation = 'vertical',
}) => {
  if (orientation === 'horizontal') {
    return (
      <div
        data-testid="context-rail"
        className={cn(
          'flex shrink-0 items-center gap-1 overflow-x-auto border-b border-zinc-200/80 px-2 scrollbar-soft dark:border-zinc-800/80',
          // Высота полосы — токен, а не «36 + отступы»: линия листа не считается
          // арифметикой, которую сломает правка паддинга.
          RAIL_ROW
        )}
      >
        {sections.map(section => (
          <RailButton
            key={section.id}
            section={section}
            active={active === section.id}
            badge={badges[section.id] ?? 0}
            note={notes?.[section.id]}
            onSelect={() => onSelect(section.id)}
          />
        ))}
      </div>
    );
  }

  return (
    <div
      data-testid="context-rail"
      className={cn(
        'flex shrink-0 flex-col border-l border-zinc-200/80 bg-white dark:border-zinc-800/80 dark:bg-zinc-950',
        PANEL_RAIL
      )}
    >
      <div
        data-testid="context-rail-sections"
        className="flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto py-2 scrollbar-none"
      >
        {sections.map(section => (
          <RailButton
            key={section.id}
            section={section}
            active={active === section.id}
            badge={badges[section.id] ?? 0}
            note={notes?.[section.id]}
            onSelect={() => onSelect(section.id)}
          />
        ))}
      </div>
    </div>
  );
};
