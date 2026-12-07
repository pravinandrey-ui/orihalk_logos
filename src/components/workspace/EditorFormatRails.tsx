import React, { useState } from 'react';
import { cn } from '@/lib/utils';
import { FormatRail } from './FormatRail';
import type { EditorMarkId } from '../../utils/editorMarkup';
import type { EditorPrefs } from '../../utils/uiPrefs';

/**
 * Слот панели форматирования вокруг текста главы.
 *
 * Слот один: вертикальный рейл `#` слева от текста, в той же нескролливающейся
 * зоне, что и название. На телефоне его заменяет плавающая пилюля
 * (`MobileFormatPill`) — колонка слева от текста там съедала ширину строки.
 */

export interface EditorRailProps {
  onFormat: (mark: EditorMarkId) => void;
  /** Вставка иллюстрации — та же панель, что и марки. */
  onInsertImage?: () => void;
  /**
   * Эпиграф главы. Инструмент живёт здесь, а не кнопкой под заголовком: пока
   * эпиграфа нет, в рабочей области о нём ничего не напоминает, а добавить его
   * можно там же, где живут остальные действия над текстом.
   */
  onEpigraph?: () => void;
}

export interface FormatRailSlotProps extends EditorRailProps {
  prefs: EditorPrefs;
  onToggleCollapsed: () => void;
  /** Дополнительные классы колонки (например, скрытие на телефоне). */
  className?: string;
}

/**
 * Вертикальный рейл слева от текста.
 *
 * Слот — ровно `w-9`, без боковых отступов: рейл стоит отдельной колонкой
 * вплотную к полю, а поле центрируется по панели парой «рейл + спейсер».
 *
 * `items-start` — рамка рейла облегает набор инструментов, а не тянется на всю
 * высоту колонки: свёрнутый рейл это одна кнопка `#`, и рамка вокруг неё.
 */
export const FormatRailSlot: React.FC<FormatRailSlotProps> = ({
  prefs,
  onFormat,
  onInsertImage,
  onEpigraph,
  onToggleCollapsed,
  className,
}) => (
  <div className={cn('flex w-9 shrink-0 items-start pb-2 pt-1.5 sm:pt-2', className)}>
    <FormatRail
      collapsed={prefs.railCollapsed}
      onToggleCollapsed={onToggleCollapsed}
      onFormat={onFormat}
      onInsertImage={onInsertImage}
      onEpigraph={onEpigraph}
    />
  </div>
);

/**
 * Ширина, с которой редактор получает вертикальный рейл `#` (`lg` = 1024px).
 *
 * Решение о колонке принимает **ширина**, а не плотность интерфейса: на планшете
 * (768–1023) плотность «full», и колонка `w-9` вместе со спейсером `w-9`
 * отбирала 72px у строки текста, хотя места на колонку там нет. На телефоне
 * (`compact`) рейла тоже нет. Наружу это правило не выходит: `useSidePanelMode`
 * — про слот боковой панели, а здесь рейл внутри редактора.
 */
export const EDITOR_RAIL_MEDIA_QUERY = '(min-width: 1024px)';

/**
 * Слой форматирования: вертикальный рейл слева от текста.
 *
 * `wide=false` — рейла нет вовсе (не «скрыт стилями»): иначе в разметке жили бы
 * два экземпляра `data-testid="format-rail"` — колонка и пилюля, и любой
 * локатор по нему стал бы неоднозначным. Классы `hidden lg:flex` дублируют
 * решение на случай, когда JS ещё не посчитал медиазапрос.
 */
export const EditorFormatLayer: React.FC<FormatRailSlotProps & { wide: boolean }> = ({
  wide,
  className,
  ...props
}) => {
  if (!wide) return null;
  return <FormatRailSlot {...props} className={cn('hidden lg:flex', className)} />;
};

/** Спейсер той же ширины, что рейл: держит поле ровно по центру панели. */
export const EditorFormatSpacer: React.FC<{ wide: boolean }> = ({ wide }) =>
  wide ? <div aria-hidden className="hidden w-9 shrink-0 lg:block" /> : null;

/**
 * Плавающая пилюля форматирования на телефоне.
 *
 * Раньше это была полоса во всю ширину с верхней границей (~44px постоянной
 * высоты): она отнимала строку у текста и читалась как второй тулбар. Теперь —
 * `rounded-full`-пилюля в правом нижнем углу области текста, над нижними
 * вкладками:
 *
 *  - в покое одна кнопка `#` (28px; на тач-устройствах `tap-target` даёт 44px
 *    зоны нажатия);
 *  - по тапу раскрывается **весь** набор марок одним рядом (`EDITOR_MARKS`):
 *    второго шага «ещё» больше нет — лист с полным списком отнимал экран и
 *    требовал двух решений вместо одного;
 *  - переключатель `#` стоит справа и при раскрытии не двигается: марки
 *    раскрываются влево, под ним, поэтому «открыть/закрыть» — одна точка.
 *
 * Пилюля **не занимает отдельную строку раскладки**: она абсолютно
 * позиционирована внутри рамки текста, а `ChapterEditor` добавляет редактору
 * нижний отступ, чтобы последние строки не уезжали под неё.
 * `data-testid="format-rail-dock"` сохранён на контейнере — по нему e2e
 * проверяют наличие инструментов на телефоне.
 */
export const MobileFormatPill: React.FC<EditorRailProps> = ({
  onFormat,
  onInsertImage,
  onEpigraph,
}) => {
  // Раскрытость — состояние сессии, а не настройка: пилюля живёт в тексте, и её
  // «свёрнутость» не должна спорить с префом вертикального рейла.
  const [expanded, setExpanded] = useState(false);

  return (
    <div
      data-testid="format-rail-dock"
      // Правый нижний угол области текста. `env(safe-area-inset-bottom)` держит
      // пилюлю над полосой жестов, `pointer-events-none` не мешает выделять
      // текст рядом, а сама пилюля возвращает события себе.
      className="pointer-events-none absolute right-2 z-20 flex justify-end"
      style={{ bottom: 'calc(0.5rem + var(--safe-bottom))' }}
    >
      <div className="pointer-events-auto rounded-full border border-zinc-200/80 bg-white/95 shadow-lg backdrop-blur dark:border-zinc-800/80 dark:bg-zinc-900/95">
        <FormatRail
          orientation="pill"
          collapsed={!expanded}
          onToggleCollapsed={() => setExpanded(value => !value)}
          onFormat={onFormat}
          onInsertImage={onInsertImage}
          onEpigraph={onEpigraph}
          togglePosition="end"
        />
      </div>
    </div>
  );
};

/**
 * Пилюля для узких экранов: до `lg` она — единственный вход в форматирование,
 * на широком экране пилюли нет вовсе (рейл уже слева от текста). Скрывать её
 * стилями нельзя по той же причине, что и рейл: два `format-rail` в разметке
 * ломают локаторы e2e.
 */
export const EditorFormatPill: React.FC<EditorRailProps & { wide: boolean }> = ({
  wide,
  ...props
}) => (wide ? null : <MobileFormatPill {...props} />);
