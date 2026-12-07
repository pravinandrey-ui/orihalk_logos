import React, { useState } from 'react';
import { Archive, FolderSearch, Loader2, Save } from 'lucide-react';
import { Button } from '../ui/button';
import { Switch } from '../ui/switch';
import { cn } from '@/lib/utils';
import { useWorkspaceCopies } from '../../hooks/useWorkspaceCopies';
import { workspaceCopyLabel } from '../../utils/storage/workspaceCopyLabels';
import { RestoreFromFolderDialog } from './RestoreFromFolderDialog';

/**
 * «Копия всего пространства» в Настройках.
 *
 * Зеркало рукописи спасает текст книги, но не промпты, пайплайны, Библиотеку и
 * настройки. Здесь — второй, более широкий артефакт: тот же конверт, что у
 * ручной выгрузки, раз в сутки, в подпапку «Пространство» уже выбранной папки.
 *
 * **Папку второй раз не спрашиваем, но перевыбрать даём.** Вопрос «куда писать»
 * имеет один ответ, и он живёт в «Книгах» → «Сохранение и копии»: там видно
 * состояние синхронизации и там же кнопка «Выбрать другую…». Вторая точка выбора
 * была бы вторым ответом, поэтому здесь только подпись папки.
 *
 * Текст состояния — не разметка, а функция (`workspaceCopyLabel`): состояния
 * перечислены в одном месте, и на десктопе карточка не врёт про браузер.
 */
export const WorkspaceCopyCard: React.FC = () => {
  const view = useWorkspaceCopies();
  const [restoreOpen, setRestoreOpen] = useState(false);

  const label = workspaceCopyLabel({
    support: view.support,
    enabled: view.enabled,
    status: view.status,
    copies: view.copies,
    keep: view.keep,
  });

  return (
    <section
      data-testid="workspace-copy-card"
      className="min-w-0 rounded-2xl border border-border bg-card p-5 shadow-sm"
    >
      <header className="flex items-start gap-3">
        <div className="rounded-xl bg-primary/10 p-2 text-primary dark:bg-primary/15">
          <Archive className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-foreground">Копия всего пространства</h2>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Книги, промпты, пайплайны, Библиотека и настройки — одним файлом в выбранную папку. Один
            файл в сутки, последние {view.keep} хранятся: это страховка от «браузер потерял базу».
          </p>
        </div>
      </header>

      <div className="mt-4 space-y-2.5">
        <label className="flex cursor-pointer items-start justify-between gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-muted/40">
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-semibold text-foreground">
              Хранить суточную копию в папке
            </span>
            <span
              data-testid="workspace-copy-switch-note"
              className="mt-0.5 block text-2xs leading-relaxed text-muted-foreground"
            >
              {label.hint
                ? label.hint
                : view.folderLabel
                  ? `Папка: «${view.folderLabel}» · подпапка «Пространство»`
                  : 'Папка выбирается в «Книгах» → «Сохранение и копии» и общая с копией рукописи.'}
            </span>
          </span>
          {/* Включать то, что ничего не делает, нельзя: где канал ещё не
              подключён, тумблер выключен, а причина названа подписью выше. */}
          <Switch
            checked={view.enabled && label.runnable}
            disabled={!label.runnable}
            onCheckedChange={view.toggle}
            aria-label="Хранить суточную копию пространства в папке"
            data-testid="workspace-copy-toggle"
            className="mt-0.5"
          />
        </label>

        <p
          data-testid="workspace-copy-status"
          className={cn(
            'rounded-xl px-3 py-2 text-2xs leading-relaxed',
            label.tone === 'warning'
              ? 'bg-warning/10 text-warning'
              : label.tone === 'success'
                ? 'bg-success/10 text-success'
                : 'bg-muted/60 text-muted-foreground'
          )}
        >
          {label.text}
        </p>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            data-testid="workspace-copy-save"
            disabled={!label.runnable || view.status.kind === 'saving'}
            onClick={() => void view.saveNow()}
            className="gap-1.5 rounded-xl text-xs"
          >
            {view.status.kind === 'saving' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5 text-primary" />
            )}
            Сохранить сейчас
          </Button>
          <Button
            variant="outline"
            size="sm"
            data-testid="workspace-copy-restore"
            disabled={!view.supported || view.copies.length === 0}
            onClick={() => {
              void view.refresh();
              setRestoreOpen(true);
            }}
            className="gap-1.5 rounded-xl text-xs"
          >
            <FolderSearch className="h-3.5 w-3.5 text-primary" />
            Восстановить из папки…
          </Button>
        </div>
      </div>

      <RestoreFromFolderDialog
        open={restoreOpen}
        onOpenChange={setRestoreOpen}
        copies={view.copies}
        keep={view.keep}
        onRestore={async name => {
          const result = await view.restore(name);
          if (result.success) void view.refresh();
          return result;
        }}
      />
    </section>
  );
};
