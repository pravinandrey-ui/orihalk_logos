import React from 'react';
import { ArrowUpRight, Eye, Lock } from 'lucide-react';
import { Button } from '../ui/button';
import { emitAppCommand } from '../../utils/commandBus';
import { SETTINGS_ENTRIES } from '../../data/settingsRegistry';
import { useUiMode } from '../../hooks/useUiMode';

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
 * **Ссылки работают.** `open-agent-tab` ведёт на вкладку «Детали», а она
 * `expertOnly`: в простом режиме `changeTab` её молча отбрасывал, и нажатие
 * «никуда не переносило». Лечим не молчанием, а честной пометкой: строка видна,
 * несёт бейдж «только в экспертном режиме» и рядом инлайн-кнопку включения
 * режима. В экспертном режиме пометки нет — строка просто ведёт в «Детали».
 */
export const SettingsAdvanced: React.FC = () => {
  const entries = SETTINGS_ENTRIES.filter(entry => entry.section === 'advanced');
  const { isExpert, setMode } = useUiMode();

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
                  const command = entry.route.command;
                  // «Детали» — экспертный раздел: в простом режиме `changeTab`
                  // её отбрасывает. Включаем режим здесь же, а не молча
                  // проглатываем нажатие. Команду отправляем **после** смены
                  // режима: `changeTab` читает его из замыкания текущего рендера,
                  // и команда в том же тике увидела бы ещё «простой».
                  if (isExpert) {
                    emitAppCommand(command);
                    return;
                  }
                  setMode('expert');
                  window.setTimeout(() => emitAppCommand(command), 0);
                }}
                className="group flex min-w-0 flex-1 items-start gap-2.5 rounded-xl px-1.5 py-1 text-left transition-colors hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 dark:hover:bg-zinc-800/60"
              >
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    <span className="min-w-0 break-words">{entry.title}</span>
                    {!isExpert && (
                      <span
                        data-testid={`settings-entry-expert-badge-${entry.id}`}
                        className="inline-flex shrink-0 items-center gap-1 rounded-full bg-zinc-100 px-2 py-0.5 text-2xs font-medium text-muted-foreground dark:bg-zinc-800"
                      >
                        <Lock className="h-2.5 w-2.5" />
                        только в экспертном режиме
                      </span>
                    )}
                    <ArrowUpRight className="h-3 w-3 shrink-0 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:text-primary" />
                  </span>
                  <span className="mt-0.5 block break-words text-2xs leading-relaxed text-muted-foreground">
                    {entry.description}
                  </span>
                </span>
              </button>

              {!isExpert && (
                <Button
                  variant="outline"
                  size="sm"
                  data-testid={`settings-entry-enable-expert-${entry.id}`}
                  onClick={() => setMode('expert')}
                  className="shrink-0"
                >
                  <Eye />
                  Включить экспертный режим
                </Button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
