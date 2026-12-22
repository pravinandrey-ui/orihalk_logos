import React from 'react';
import { Search, X } from 'lucide-react';
import { Input } from '../ui/input';
import { cn } from '@/lib/utils';
import type { SettingsSearchResult } from '../../hooks/useSettingsSearch';
import { SETTINGS_SECTIONS } from '../../data/settingsRegistry';

interface SettingsSearchProps {
  value: string;
  onChange: (value: string) => void;
  results: SettingsSearchResult[];
  /** Выбор результата: открыть раздел и подсветить карточку. */
  onPick: (result: SettingsSearchResult) => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
  /** Подсказка о горячей клавише — на десктопе `/`, на мобильном не нужна. */
  showShortcut?: boolean;
}

/**
 * Поиск по реестру настроек.
 *
 * Результаты — «раздел → название → пояснение»: видно, что нашлось и куда это
 * ведёт, ещё до перехода. Список рисуется под полем поверх содержимого, на
 * мобильном занимает всю ширину — иначе строки обрезались бы.
 */
export const SettingsSearch: React.FC<SettingsSearchProps> = ({
  value,
  onChange,
  results,
  onPick,
  inputRef,
  showShortcut = true,
}) => {
  const query = value.trim();
  const showResults = query.length > 0;

  return (
    <div className="relative">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          ref={inputRef}
          value={value}
          data-testid="settings-search-input"
          placeholder="Найти настройку…"
          aria-label="Найти настройку"
          onChange={event => onChange(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Escape') {
              onChange('');
              event.currentTarget.blur();
            }
            if (event.key === 'Enter' && results.length > 0) {
              event.preventDefault();
              onPick(results[0]);
            }
          }}
          className="h-9 rounded-xl pl-9 pr-16 text-sm"
        />
        {value ? (
          <button
            type="button"
            onClick={() => onChange('')}
            aria-label="Очистить поиск"
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : (
          showShortcut && (
            <kbd className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 text-2xs text-muted-foreground dark:border-zinc-700 dark:bg-zinc-800 sm:block">
              /
            </kbd>
          )
        )}
      </div>

      {showResults && (
        <div
          data-testid="settings-search-results"
          className="absolute inset-x-0 top-full z-30 mt-1.5 max-h-[50vh] overflow-y-auto rounded-xl border border-zinc-200 bg-white p-1 shadow-lg dark:border-zinc-800 dark:bg-zinc-900"
        >
          {results.length === 0 ? (
            <p className="px-3 py-3 text-xs leading-relaxed text-muted-foreground">
              Ничего не нашлось. Попробуйте «тема», «ключ» или «сохранение».
            </p>
          ) : (
            <ul>
              {results.map(({ entry }) => {
                const section = SETTINGS_SECTIONS.find(item => item.id === entry.section);
                return (
                  <li key={entry.id}>
                    <button
                      type="button"
                      data-testid={`settings-search-result-${entry.id}`}
                      onClick={() => onPick({ entry, score: 0 })}
                      className={cn(
                        'flex w-full flex-col gap-0.5 rounded-lg px-2.5 py-2 text-left transition-colors',
                        'hover:bg-zinc-50 focus-visible:bg-zinc-50 focus-visible:outline-none dark:hover:bg-zinc-800/60 dark:focus-visible:bg-zinc-800/60'
                      )}
                    >
                      <span className="flex items-center gap-1.5 text-2xs uppercase tracking-wide text-muted-foreground">
                        {section?.title ?? entry.section}
                        {entry.route.kind === 'command' && (
                          <span className="rounded bg-primary/10 px-1 py-px text-2xs font-semibold normal-case text-primary">
                            Детали
                          </span>
                        )}
                      </span>
                      <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        {entry.title}
                      </span>
                      <span className="text-2xs leading-relaxed text-muted-foreground">
                        {entry.description}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
