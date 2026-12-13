import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import { emitAppCommand } from '../../utils/commandBus';
import { SETTINGS_ENTRIES } from '../../data/settingsRegistry';

/**
 * Раздел «Тонкая настройка»: входы в «Детали», а не перенесённые компоненты.
 *
 * Строки строятся по реестру — записи с разделом `advanced`. Поэтому новый вход
 * нельзя добавить «в обход поиска»: он либо в реестре (и тогда находится), либо
 * его нет вовсе.
 *
 * **Одна рамка.** Раньше каждая строка была кнопкой со своей рамкой внутри
 * карточки — «коробка в коробке». Теперь рамка у карточки, а строки разделены
 * волосяными линиями (`divide-y`) и живут на нейтральной поверхности.
 *
 * **Ссылки работают.** `open-agent-tab` ведёт на вкладку «Детали», и раздел
 * доступен всегда: деления на режимы больше нет, поэтому нажатие не нужно
 * «включать» отдельным тумблером.
 */
export const SettingsAdvanced: React.FC = () => {
  const entries = SETTINGS_ENTRIES.filter(entry => entry.section === 'advanced');

  return (
    <div className="min-w-0 space-y-2">
      <div className="min-w-0 rounded-2xl border border-zinc-200/80 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <p className="p-5 pb-3 text-xs leading-relaxed text-muted-foreground">
          Агенты, пайплайны и промпты живут в разделе «Детали» — здесь только входы. Ничего не
          дублируется: один экран, одна правка.
        </p>

        <div
          className="divide-y divide-zinc-200/70 border-t border-zinc-200/70 dark:divide-zinc-800 dark:border-zinc-800"
          data-testid="settings-advanced-list"
        >
          {entries.map(entry => (
            <div
              key={entry.id}
              data-testid={`settings-entry-${entry.id}`}
              className="flex min-w-0 flex-wrap items-center gap-2 px-3 py-2.5 sm:flex-nowrap"
            >
              <button
                type="button"
                onClick={() => {
                  if (entry.route.kind !== 'command') return;
                  // Команда в локальной переменной: внутри колбэка сужение типа
                  // по `entry.route` теряется.
                  emitAppCommand(entry.route.command);
                }}
                className="group flex min-w-0 flex-1 items-start gap-2.5 rounded-xl px-1.5 py-1 text-left transition-colors hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 dark:hover:bg-zinc-800/60"
              >
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    <span className="min-w-0 break-words">{entry.title}</span>
                    <ArrowUpRight className="h-3 w-3 shrink-0 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:text-primary" />
                  </span>
                  <span className="mt-0.5 block break-words text-2xs leading-relaxed text-muted-foreground">
                    {entry.description}
                  </span>
                </span>
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
