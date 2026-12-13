import React from 'react';
import { cn } from '@/lib/utils';
import { Badge } from './badge';

/**
 * Поля панели описания: строки «метка → значение» и чипы.
 *
 * Один общий примитив на две панели — Библиотеку и панель стиля. Раньше файл жил
 * в `agents-config/library/`, и `components/style/StyleOperatorTable` тянул
 * зависимость из раздела Библиотеки; теперь владелец грамматики один и лежит он
 * в `ui/` (доменных импортов здесь нет).
 *
 * Бывшие `CardField…` без карточного шелла: запись в Библиотеке теперь одна —
 * строка в списке плюс панель, — и панель читается сверху вниз теми же парами
 * «метка / значение». Тексты здесь **не обрезаются**: панель существует ровно
 * затем, чтобы показать запись целиком (в строке осталась одна строка подсказки).
 *
 * Типографика одна на все разделы: метка — капс 11px, значение — 12px с
 * `leading-relaxed`, образец — тот же кегль, но `font-serif`. Раньше один и тот
 * же список операторов печатался 11px в одном разделе и 16px в другом.
 *
 * `compact` — плотность, а не кегли: в карточке идеи мастера и предпросмотре
 * операторов тот же список идёт шагом `space-y-1` вместо `space-y-1.5`.
 */

export const DetailFields: React.FC<{
  children: React.ReactNode;
  /** Плотный список для карточек и предпросмотров: шаг `space-y-1`. */
  compact?: boolean;
  className?: string;
}> = ({ children, compact, className }) => (
  <dl
    className={cn(
      'text-xs leading-relaxed',
      compact ? 'space-y-1' : 'space-y-1.5',
      className
    )}
  >
    {children}
  </dl>
);

export const DetailField: React.FC<{ label: string; children: React.ReactNode }> = ({
  label,
  children,
}) => (
  // Метка тише значения: она называет данные, а не спорит с ними.
  <div className="flex gap-2">
    <dt className="w-[88px] shrink-0 text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
      {label}
    </dt>
    <dd className="min-w-0 flex-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
      {children}
    </dd>
  </div>
);

/**
 * Образец стиля: текст в кавычках, без бейджа источника.
 *
 * Источник — это **имя поля** (`quoteFieldLabel`), а не третья плашка рядом:
 * «Пример фраз» / «Фрагмент в общественном достоянии» / «Ваш образец». Бейджи
 * остались в строках списков, где источник — статус записи.
 */
export const DetailQuoteField: React.FC<{ label: string; quote?: string | null }> = ({
  label,
  quote,
}) => {
  if (!quote || !quote.trim()) return null;
  return (
    <DetailField label={label}>
      <span className="font-serif text-xs leading-relaxed">«{quote}»</span>
    </DetailField>
  );
};

/** Значение-список: чипы вместо перечисления через запятую. */
export const DetailChips: React.FC<{ items: string[]; limit?: number }> = ({ items, limit }) => {
  if (items.length === 0) return <span className="text-muted-foreground">—</span>;
  const shown = limit ? items.slice(0, limit) : items;
  const rest = items.length - shown.length;
  return (
    <span className="flex flex-wrap items-center gap-1">
      {shown.map(item => (
        <Badge key={item} variant="neutral" size="sm">
          {item}
        </Badge>
      ))}
      {rest > 0 && <span className="text-muted-foreground">+{rest}</span>}
    </span>
  );
};
