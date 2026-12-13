import React, { useMemo, useState } from 'react';
import { ChevronDown, PieChart } from 'lucide-react';
import { formatBytes } from '../../utils/bytes';
import { storageBreakdown } from '../../utils/storage/storageBreakdown';

/**
 * «Что занимает место» — разбивка данных приложения по ключам.
 *
 * Зачем: индикатор показывал одну цифру («324 КБ»), и было неясно, что её
 * занимает. Одна цифра не отвечает на единственный вопрос автора — «что можно
 * убрать». Список ключей отвечает: книга, черновик мастера, журнал вызовов.
 *
 * Разбивка считается при раскрытии, а не на каждый рендер: чтение всех записей
 * хранилища — это работа, которой не должно быть в обычном показе плашки.
 */
export const StorageBreakdownPanel: React.FC = () => {
  const [open, setOpen] = useState(false);
  const groups = useMemo(() => (open ? storageBreakdown() : []), [open]);

  const total = groups.reduce((sum, group) => sum + group.bytes, 0);
  const visible = groups.filter(group => group.bytes > 0 || group.id === 'books');

  return (
    <div className="border-t border-zinc-200/70 pt-2 dark:border-zinc-800">
      <button
        type="button"
        data-testid="storage-breakdown-toggle"
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}
        className="inline-flex items-center gap-1 rounded-full px-1 text-2xs font-medium text-muted-foreground transition-colors hover:text-primary"
      >
        <PieChart className="h-3.5 w-3.5" />
        Что занимает место
        <ChevronDown className={`h-3 w-3 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div data-testid="storage-breakdown" className="mt-2 space-y-1.5">
          {visible.map(group => {
            const share = total > 0 ? Math.round((group.bytes / total) * 100) : 0;
            return (
              <div
                key={group.id}
                data-testid={`storage-breakdown-${group.id}`}
                className="rounded-xl border border-zinc-200/80 px-2.5 py-2 dark:border-zinc-800"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="min-w-0 break-words text-2xs font-semibold text-zinc-700 dark:text-zinc-300">
                    {group.label}
                  </span>
                  <span className="shrink-0 text-2xs tabular-nums text-muted-foreground">
                    {formatBytes(group.bytes)}
                    {total > 0 ? ` · ${share}%` : ''}
                  </span>
                </div>
                {/* Полоска доли: цифры рядом уже есть, полоска отвечает «много или мало». */}
                <div
                  aria-hidden
                  className="mt-1 h-1 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800"
                >
                  <div
                    className="h-full rounded-full bg-primary/70"
                    style={{ width: `${Math.max(share, group.bytes > 0 ? 2 : 0)}%` }}
                  />
                </div>
                {group.keys.length > 0 && (
                  <p className="mt-1 break-words text-2xs text-muted-foreground">
                    {group.keys
                      .slice(0, 3)
                      .map(entry => `${shortKey(entry.key)} — ${formatBytes(entry.bytes)}`)
                      .join(' · ')}
                    {group.keys.length > 3 ? ` · ещё ${group.keys.length - 3}` : ''}
                  </p>
                )}
              </div>
            );
          })}
          <p className="text-2xs leading-snug text-muted-foreground">
            Это данные Орихалка. Браузер оценивает весь origin больше — в него входят чужие ключи,
            сервис-воркеры и кэши.
          </p>
        </div>
      )}
    </div>
  );
};

/**
 * Короткая подпись ключа: `book_<id>` читается как «книга», служебные ключи — по
 * последнему сегменту. Полное имя прячется в подсказке строки группы.
 */
function shortKey(key: string): string {
  if (key.startsWith('book_')) return 'книга';
  const parts = key.split('-').filter(Boolean);
  return parts.length > 1 ? parts.slice(-2).join('-') : key;
}
