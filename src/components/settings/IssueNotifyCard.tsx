import React from 'react';
import { BellOff } from 'lucide-react';
import { useBookStore } from '../../stores/useBookStore';
import { useIssueNotify } from '../../hooks/useIssueNotify';
import { setBookNotifyMuted } from '../../utils/issueNotify';
import { Switch } from '../ui/switch';

/**
 * «Уведомления и предупреждения» в Настройках → Интерфейс.
 *
 * Тумблер действует на **открытую книгу** — поэтому подпись называет её по
 * имени, чтобы настройка не читалась как «выключить всё». Реестр причин в
 * «Аналитике» тумблер не отключает: он остаётся доступным всегда.
 *
 * Хранение — предпочтение устройства (`utils/issueNotify.ts`), а не данные
 * книги: миграция книг не нужна, и настройка не уезжает в бэкап.
 */
export const IssueNotifyCard: React.FC = () => {
  const book = useBookStore(state => state.currentBook);
  const prefs = useIssueNotify();
  const muted = !!book && prefs.mutedBooks.includes(book.id);

  return (
    <section
      data-testid="issue-notify-settings"
      className="min-w-0 rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
    >
      <header className="flex items-start gap-3">
        <div className="rounded-xl bg-primary/10 p-2 text-primary dark:bg-primary/15">
          <BellOff className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
            Уведомления и предупреждения
          </h2>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Бейдж под строкой действий называет главную проблему открытой главы — то, что
            стоит поправить первым. Здесь его можно выключить для книги, а для одной главы — в
            меню «…».
          </p>
        </div>
      </header>

      <div className="mt-4">
        {book ? (
          <label className="flex cursor-pointer items-start justify-between gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/60">
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-semibold text-zinc-800 dark:text-zinc-100">
                Не показывать предупреждения для книги «{book.title}»
              </span>
              <span className="mt-0.5 block text-2xs leading-relaxed text-muted-foreground">
                Полный список замечаний остаётся в «Аналитике» — он доступен всегда. Настройка
                хранится на этом устройстве.
              </span>
            </span>
            <Switch
              checked={muted}
              onCheckedChange={checked => setBookNotifyMuted(book.id, checked)}
              aria-label={`Не показывать предупреждения для книги «${book.title}»`}
              data-testid="issue-notify-book-toggle"
              className="mt-0.5"
            />
          </label>
        ) : (
        <p className="rounded-xl bg-zinc-50 px-3 py-4 text-center text-2xs text-muted-foreground dark:bg-zinc-800/40">
            Книга не открыта: выберите её в «Проектах», чтобы настроить уведомления.
          </p>
        )}
      </div>
    </section>
  );
};
