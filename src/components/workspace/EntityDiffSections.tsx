import React from 'react';
import { ExtractedEntityDiff } from '../../types/agent';
import {
  RejectedDiffRecord,
  SOURCE_QUOTE_REJECT_LABELS,
  allDiffKeys,
  diffItemKey,
  isLockedDiffRecord,
} from '../../types/revision';
import { Checkbox } from '../ui/checkbox';
import { Users, MapPin, Package, GitBranch, AlertCircle, Quote, ListChecks, Sparkles } from 'lucide-react';

/** Новые проверяемые инварианты (canonFacts) прямо в строке превью. */
const CanonFactsInline: React.FC<{ facts?: string[] }> = ({ facts }) => {
  const list = (facts || []).map(f => f.trim()).filter(Boolean);
  if (list.length === 0) return null;
  return (
    <span className="mt-1 block text-2xs leading-snug text-success dark:text-success">
      <ListChecks className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />
      Инварианты: {list.join('; ')}
    </span>
  );
};

/** Все цитаты-первоисточники диффа (по одной на каждый пункт изменения). */
function collectDiffQuotes(diff: ExtractedEntityDiff): string[] {
  const lists: Array<Array<{ sourceQuote?: string }> | undefined> = [
    diff.charactersToCreate,
    diff.charactersToUpdate,
    diff.locationsToCreate,
    diff.locationsToUpdate,
    diff.itemsToCreate,
    diff.itemsToUpdate,
    diff.plotLinesToCreate,
    diff.plotLinesToUpdate,
  ];
  const quotes: string[] = [];
  for (const list of lists) {
    for (const item of list || []) {
      if (item?.sourceQuote?.trim()) quotes.push(item.sourceQuote.trim());
    }
  }
  return quotes;
}

/** Подписи категорий для блока записей без цитаты. */
const REJECTED_CATEGORY_LABELS: Record<string, string> = {
  charactersToCreate: 'Новый персонаж',
  charactersToUpdate: 'Персонаж',
  locationsToCreate: 'Новая локация',
  locationsToUpdate: 'Локация',
  itemsToCreate: 'Новый предмет',
  itemsToUpdate: 'Предмет',
  plotLinesToCreate: 'Новая линия',
  plotLinesToUpdate: 'Сюжетная линия',
};

/**
 * Записи «Мира», отброшенные проверкой цитат.
 *
 * Автоматически они не применяются: дословной цитаты из текста главы нет, а
 * значит подтверждать факт нечем. Автор видит их серым списком с причиной и
 * ставит галочку сам — это его решение, а не доверие модели.
 */
export function EntityRejectedSection({
  rejected,
  checked,
  onToggle,
}: {
  rejected: RejectedDiffRecord[];
  checked: (index: number) => boolean;
  onToggle: (item: RejectedDiffRecord, index: number) => void;
}) {
  if (rejected.length === 0) return null;
  return (
    <div
      data-testid="entity-rejected"
      className="space-y-1.5 rounded-2xl border border-warning/30 bg-warning/5 p-3.5 dark:border-warning/30 dark:bg-warning/10"
    >
      <div className="flex items-center gap-1.5 text-xs font-bold text-warning">
        <AlertCircle className="h-3.5 w-3.5" />
        Не подтверждено цитатой ({rejected.length})
      </div>
      <p className="text-2xs leading-snug text-muted-foreground">
        Эти записи не попали в дифф: дословной цитаты из текста главы нет. Отметьте,
        если берёте факт на себя.
      </p>
      {rejected.map((item, index) => (
        <label
          key={`${item.category}-${item.name}-${index}`}
          className="flex cursor-pointer items-start gap-2.5 rounded-lg px-1 py-0.5 text-xs hover:bg-zinc-50 dark:hover:bg-zinc-800/40"
        >
          <Checkbox
            checked={checked(index)}
            onCheckedChange={() => onToggle(item, index)}
            className="mt-0.5 shrink-0"
          />
          <span className="min-w-0 flex-1 text-muted-foreground dark:text-zinc-400">
            <span className="font-semibold text-zinc-600 dark:text-zinc-300">
              {REJECTED_CATEGORY_LABELS[item.category] || item.category}: {item.name}
            </span>
            <span className="ml-1.5 rounded-md bg-zinc-200/70 px-1.5 py-0.5 text-2xs font-semibold uppercase tracking-wide text-zinc-600 dark:bg-zinc-700/60 dark:text-zinc-300">
              нет цитаты
            </span>
            <span className="mt-1 block text-2xs italic leading-snug">
              {SOURCE_QUOTE_REJECT_LABELS[item.reason]}
            </span>
          </span>
        </label>
      ))}
    </div>
  );
}

/**
 * Список изменений мира по категориям: выбор пунктов, счётчики и «пустой дифф».
 *
 * Пустой дифф — валидный успешный ответ Хранителя мира, поэтому вместо пустых
 * категорий показывается пояснение: глава всё равно будет отмечена как учтённая
 * (провенанс Библии двигает применение, а не наличие пунктов).
 */
export function EntityDiffSections({
  diff,
  selected,
  onToggle,
}: {
  diff: ExtractedEntityDiff;
  selected: Set<string>;
  onToggle: (key: string) => void;
}) {
  const allKeys = allDiffKeys(diff);
  const totalItems = allKeys.length;
  const selectedCount = selected.size;
  const quotes = collectDiffQuotes(diff);
  const empty = totalItems === 0;

  const totalCreates =
    (diff.charactersToCreate?.length || 0) +
    (diff.locationsToCreate?.length || 0) +
    (diff.itemsToCreate?.length || 0) +
    (diff.plotLinesToCreate?.length || 0);

  const totalUpdates =
    (diff.charactersToUpdate?.length || 0) +
    (diff.locationsToUpdate?.length || 0) +
    (diff.itemsToUpdate?.length || 0) +
    (diff.plotLinesToUpdate?.length || 0);

  const hasCharacters =
    (diff.charactersToCreate?.length || 0) > 0 || (diff.charactersToUpdate?.length || 0) > 0;
  const hasLocations =
    (diff.locationsToCreate?.length || 0) > 0 || (diff.locationsToUpdate?.length || 0) > 0;
  const hasItems = (diff.itemsToCreate?.length || 0) > 0 || (diff.itemsToUpdate?.length || 0) > 0;
  const hasPlotLines =
    (diff.plotLinesToCreate?.length || 0) > 0 || (diff.plotLinesToUpdate?.length || 0) > 0;

  /** «Отметить все» / «Снять все» — по одному вызову на пункт (чекбоксы свои). */
  const toggleAll = () => {
    const clear = selectedCount === totalItems;
    for (const key of allKeys) {
      if (clear ? selected.has(key) : !selected.has(key)) onToggle(key);
    }
  };

  const renderRow = (
    category: string,
    index: number,
    content: React.ReactNode,
    quote?: string,
    locked = false
  ) => {
    const key = diffItemKey(category, index);
    const trimmedQuote = quote?.trim();
    const Wrapper = locked ? 'div' : 'label';
    return (
      <Wrapper
        key={key}
        className={`flex items-start gap-2.5 text-xs py-0.5 rounded-lg px-1 ${
          locked ? 'bg-primary/5' : 'cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-800/40'
        }`}
      >
        {locked ? (
          <span
            title="Закрытие арки применяется всегда: линию фиксирует Хранитель мира по тексту главы"
            className="mt-0.5 shrink-0 rounded-md border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-2xs font-semibold text-primary"
          >
            Закрытие
          </span>
        ) : (
          <Checkbox
            checked={selected.has(key)}
            onCheckedChange={() => onToggle(key)}
            className="mt-0.5 shrink-0"
          />
        )}
        <span className="flex-1 min-w-0">
          {content}
          {trimmedQuote ? (
            <span
              title={trimmedQuote}
              className="mt-1 flex items-start gap-1 border-l-2 border-zinc-200 pl-2 text-2xs italic leading-snug text-muted-foreground dark:border-zinc-700 dark:text-muted-foreground"
            >
              <Quote className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-70" />
              <span className="min-w-0">
                «{trimmedQuote.length > 150 ? `${trimmedQuote.slice(0, 150)}…` : trimmedQuote}»
              </span>
            </span>
          ) : (
            <span className="mt-1 block pl-2 text-2xs italic text-zinc-300 dark:text-zinc-600">
              Цитата не указана
            </span>
          )}
        </span>
      </Wrapper>
    );
  };

  return (
    <div className="space-y-3">
      {empty && (
        <div
          data-testid="entity-diff-empty"
          className="flex items-start gap-2 rounded-2xl border border-success/25 bg-success/10 px-3.5 py-3 text-xs leading-snug text-success dark:border-success/30 dark:bg-success/15"
        >
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Изменений для Библии не найдено. Глава будет отмечена как учтённая — больше ничего
            делать не нужно.
          </span>
        </div>
      )}

      {totalItems > 0 && quotes.length === 0 && (
        <div className="flex items-start gap-2 rounded-2xl border border-zinc-200/80 bg-zinc-50/80 px-3.5 py-2.5 text-2xs leading-snug text-muted-foreground dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-muted-foreground">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <span>Цитаты не получены: проверьте изменения особенно внимательно.</span>
        </div>
      )}

      {!empty && (
        <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground uppercase tracking-wider px-1">
          <span>Изменения в базе Библии</span>
          <div className="flex items-center gap-2">
            <span className="text-primary font-bold">
              +{totalCreates} новых, ~{totalUpdates} обновлено
            </span>
            <button
              onClick={toggleAll}
              className="text-2xs text-primary dark:text-primary underline font-normal normal-case"
            >
              {selectedCount === totalItems ? 'Снять все' : 'Отметить все'}
            </button>
          </div>
        </div>
      )}

      {/* Персонажи */}
      {hasCharacters && (
        <div className="p-3.5 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-bold text-zinc-800 dark:text-zinc-200 mb-1">
            <Users className="w-3.5 h-3.5 text-primary" /> Персонажи
          </div>
          {diff.charactersToCreate?.map((c, i) =>
            renderRow(
              'charactersToCreate',
              i,
              <span className="text-zinc-600 dark:text-muted-foreground">
                <span className="font-semibold text-success dark:text-success">
                  [Новый] {c.name}:
                </span>{' '}
                {c.description}
                <CanonFactsInline facts={c.canonFacts} />
              </span>,
              c.sourceQuote
            )
          )}
          {diff.charactersToUpdate?.map((c, i) =>
            renderRow(
              'charactersToUpdate',
              i,
              <span className="text-zinc-600 dark:text-muted-foreground">
                <span className="font-semibold text-primary dark:text-primary">
                  [Обновление] {c.name}:
                </span>{' '}
                {c.statusChangeReason || c.descriptionUpdate || 'Обновление состояния'}
                {c.status && c.status !== 'active' && (
                  <span className="ml-1 text-2xs font-bold text-danger">(Статус: {c.status})</span>
                )}
                <CanonFactsInline facts={c.canonFacts} />
              </span>,
              c.sourceQuote
            )
          )}
        </div>
      )}

      {/* Локации */}
      {hasLocations && (
        <div className="p-3.5 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-bold text-zinc-800 dark:text-zinc-200 mb-1">
            <MapPin className="w-3.5 h-3.5 text-info" /> Локации
          </div>
          {diff.locationsToCreate?.map((l, i) =>
            renderRow(
              'locationsToCreate',
              i,
              <span className="text-zinc-600 dark:text-muted-foreground">
                <span className="font-semibold text-success dark:text-success">
                  [Новая] {l.name}:
                </span>{' '}
                {l.description}
                <CanonFactsInline facts={l.canonFacts} />
              </span>,
              l.sourceQuote
            )
          )}
          {diff.locationsToUpdate?.map((l, i) =>
            renderRow(
              'locationsToUpdate',
              i,
              <span className="text-zinc-600 dark:text-muted-foreground">
                <span className="font-semibold text-info dark:text-info">
                  [Обновление] {l.name}:
                </span>{' '}
                {l.descriptionUpdate || 'Изменение статуса'}
                <CanonFactsInline facts={l.canonFacts} />
              </span>,
              l.sourceQuote
            )
          )}
        </div>
      )}

      {/* Предметы */}
      {hasItems && (
        <div className="p-3.5 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-bold text-zinc-800 dark:text-zinc-200 mb-1">
            <Package className="w-3.5 h-3.5 text-warning" /> Предметы
          </div>
          {diff.itemsToCreate?.map((it, i) =>
            renderRow(
              'itemsToCreate',
              i,
              <span className="text-zinc-600 dark:text-muted-foreground">
                <span className="font-semibold text-success dark:text-success">
                  [Создан] {it.name}:
                </span>{' '}
                {it.description}
                <CanonFactsInline facts={it.canonFacts} />
              </span>,
              it.sourceQuote
            )
          )}
          {diff.itemsToUpdate?.map((it, i) =>
            renderRow(
              'itemsToUpdate',
              i,
              <span className="text-zinc-600 dark:text-muted-foreground">
                <span className="font-semibold text-warning dark:text-warning">
                  [Обновление] {it.name}:
                </span>{' '}
                {it.newOwnerName ? `Новый владелец: ${it.newOwnerName}` : 'Изменение статуса'}
                <CanonFactsInline facts={it.canonFacts} />
              </span>,
              it.sourceQuote
            )
          )}
        </div>
      )}

      {/* Сюжетные арки */}
      {hasPlotLines && (
        <div className="p-3.5 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-bold text-zinc-800 dark:text-zinc-200 mb-1">
            <GitBranch className="w-3.5 h-3.5 text-primary" /> Сюжетные линии
          </div>
          {diff.plotLinesToCreate?.map((p, i) =>
            renderRow(
              'plotLinesToCreate',
              i,
              <span className="text-zinc-600 dark:text-muted-foreground">
                <span className="font-semibold text-success dark:text-success">
                  [Новая ветка] {p.name}:
                </span>{' '}
                {p.description}
                <CanonFactsInline facts={p.canonFacts} />
              </span>,
              p.sourceQuote
            )
          )}
          {diff.plotLinesToUpdate?.map((p, i) => {
            const closes = isLockedDiffRecord('plotLinesToUpdate', p);
            return renderRow(
              'plotLinesToUpdate',
              i,
              <span className="text-zinc-600 dark:text-muted-foreground">
                <span className="font-semibold text-primary dark:text-primary">
                  {closes ? '[Закрытие]' : '[Прогресс]'} {p.name}:
                </span>{' '}
                {p.resolutionSummary || p.progressNotes || `Статус: ${p.status}`}
                <CanonFactsInline facts={p.canonFacts} />
              </span>,
              p.sourceQuote,
              closes
            );
          })}
        </div>
      )}
    </div>
  );
}
