import React, { useState } from 'react';
import { Book } from '../../types/book';
import type { GenerationMode } from '../../hooks/continuousRunMode';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Checkbox } from '../ui/checkbox';
import { cn } from '@/lib/utils';
import { chaptersLabel } from '../../utils/pluralize';
import { BookOpen, ListTodo, GitBranch, Play, CircleDot, Layers } from 'lucide-react';

export type ScenarioScope = 'current' | 'range' | 'book';

export interface BookScenarioOptions {
  startNumber: number;
  count: number;
  mode: GenerationMode;
  writeText: boolean;
  scope: ScenarioScope;
}

interface BookScenarioDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  book: Book | null;
  activeChapterNumber: number;
  /** Сразу писать текст тоже? (иначе — только план/контур.) */
  hasKey: boolean;
  onRun: (options: BookScenarioOptions) => void;
}

/**
 * Диалог «Сценарий книги»: охват (текущая глава / диапазон / вся книга), режим
 * (статичный контур одним проходом или зависимая цепочка — план N из итога N-1)
 * и опция «сразу писать текст».
 */
export const BookScenarioDialog: React.FC<BookScenarioDialogProps> = ({
  open,
  onOpenChange,
  book,
  activeChapterNumber,
  hasKey,
  onRun,
}) => {
  const total = book?.chapters.length ?? 1;

  const [scope, setScope] = useState<ScenarioScope>('book');
  const [from, setFrom] = useState(1);
  const [to, setTo] = useState(total);
  const [mode, setMode] = useState<GenerationMode>('dependent');
  const [writeText, setWriteText] = useState(true);

  // Пересчитываем поля при открытии под текущую книгу.
  React.useEffect(() => {
    if (!open) return;
    setFrom(Math.min(activeChapterNumber, total));
    setTo(total);
  }, [open, activeChapterNumber, total]);

  const resolved = (() => {
    if (scope === 'current') {
      return { startNumber: activeChapterNumber, count: 1 };
    }
    if (scope === 'range') {
      const startNumber = Math.max(1, Math.min(from, to));
      const endNumber = Math.max(from, to);
      return { startNumber, count: Math.max(1, endNumber - startNumber + 1) };
    }
    return { startNumber: 1, count: Math.max(1, total) };
  })();

  const handleRun = () => {
    onRun({ ...resolved, mode, writeText, scope });
    onOpenChange(false);
  };

  const scopeOptions: Array<{ id: ScenarioScope; title: string; hint: string; icon: React.ReactNode }> = [
    {
      id: 'current',
      title: 'Текущая глава',
      hint: `Только глава ${activeChapterNumber}`,
      icon: <CircleDot className="h-4 w-4" />,
    },
    {
      id: 'range',
      title: 'Диапазон',
      hint: 'С указанной по конечную главу',
      icon: <Layers className="h-4 w-4" />,
    },
    {
      id: 'book',
      title: 'Вся книга',
      hint: `Все ${chaptersLabel(total)}`,
      icon: <BookOpen className="h-4 w-4" />,
    },
  ];

  const modeOptions: Array<{ id: GenerationMode; title: string; hint: string; icon: React.ReactNode }> = [
    {
      id: 'static',
      title: 'Статичный контур',
      hint: 'Каждый план строится независимо',
      icon: <ListTodo className="h-4 w-4" />,
    },
    {
      id: 'dependent',
      title: 'Зависимая цепочка',
      hint: 'План главы N строится из итога главы N-1',
      icon: <GitBranch className="h-4 w-4" />,
    },
  ];

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="xl"
      icon={<BookOpen className="h-5 w-5" />}
      title="Сценарий книги"
      description="Спланируйте одну главу, диапазон или всю книгу — статично или зависимой цепочкой"
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} className="rounded-xl">
            Отмена
          </Button>
          <Button
            onClick={handleRun}
            disabled={writeText && !hasKey}
            className="rounded-xl gap-1.5 bg-primary text-primary-foreground hover:bg-primary/90"
          >
            <Play className="h-3.5 w-3.5" />
            {writeText ? 'Запустить сценарий' : 'Построить план'}
          </Button>
        </>
      }
    >

        <div className="my-2 space-y-4">
          {/* Охват */}
          <div className="space-y-2">
            <Label className="text-xs font-semibold text-zinc-600 dark:text-muted-foreground">Охват</Label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {scopeOptions.map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setScope(opt.id)}
                  className={cn(
                    'flex flex-col gap-1 rounded-2xl border p-3 text-left transition-colors',
                    scope === opt.id
                      ? 'border-primary/25 bg-primary/10 dark:border-primary/30 dark:bg-primary/15'
                      : 'border-zinc-200 hover:border-zinc-300 dark:border-zinc-800'
                  )}
                >
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-100">
                    <span className="text-primary">{opt.icon}</span>
                    {opt.title}
                  </span>
                  <span className="text-2xs leading-snug text-muted-foreground">{opt.hint}</span>
                </button>
              ))}
            </div>

            {scope === 'range' && (
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="space-y-1">
                  <Label className="text-2xs text-muted-foreground">С главы</Label>
                  <Input
                    type="number"
                    min={1}
                    value={from}
                    onChange={e => setFrom(parseInt(e.target.value, 10) || 1)}
                    className="rounded-xl text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-2xs text-muted-foreground">По главу</Label>
                  <Input
                    type="number"
                    min={1}
                    value={to}
                    onChange={e => setTo(parseInt(e.target.value, 10) || 1)}
                    className="rounded-xl text-xs"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Режим */}
          <div className="space-y-2">
            <Label className="text-xs font-semibold text-zinc-600 dark:text-muted-foreground">Режим</Label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {modeOptions.map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setMode(opt.id)}
                  className={cn(
                    'flex flex-col gap-1 rounded-2xl border p-3 text-left transition-colors',
                    mode === opt.id
                      ? 'border-primary/25 bg-primary/10 dark:border-primary/30 dark:bg-primary/15'
                      : 'border-zinc-200 hover:border-zinc-300 dark:border-zinc-800'
                  )}
                >
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-100">
                    <span className="text-primary">{opt.icon}</span>
                    {opt.title}
                  </span>
                  <span className="text-2xs leading-snug text-muted-foreground">{opt.hint}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Писать текст */}
          <label className="flex items-start gap-2.5 rounded-2xl border border-zinc-200 p-3 dark:border-zinc-800">
            <Checkbox
              checked={writeText}
              onCheckedChange={v => setWriteText(v === true)}
              className="mt-0.5"
            />
            <span className="text-xs text-zinc-700 dark:text-zinc-300">
              Сразу писать текст
              <span className="block text-2xs text-muted-foreground">
                Помимо планов запустится генерация текста выбранных глав.
              </span>
            </span>
          </label>

          <div className="rounded-2xl bg-zinc-50 p-3 text-2xs text-muted-foreground dark:bg-zinc-900">
            Будет обработано глав: <strong className="text-zinc-700 dark:text-zinc-300">{resolved.count}</strong> (с{' '}
            {resolved.startNumber}).{' '}
            {mode === 'dependent'
              ? 'Каждый следующий план опирается на итог предыдущей главы.'
              : 'Планы строятся независимо друг от друга.'}
          </div>

          {writeText && !hasKey && (
            <div className="rounded-2xl border border-warning/25 bg-warning/10 p-3 text-2xs text-warning dark:border-warning/30 dark:bg-warning/15 dark:text-warning">
              Для генерации текста нужен API-ключ. Сейчас можно построить только план (снимите галочку).
            </div>
          )}
        </div>

    </ModalShell>
  );
};
