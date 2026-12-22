import React, { useEffect, useRef, useState } from 'react';
import { Book, BookKind, GenerationChannel } from '../../types/book';
import { hasActiveApiKey } from '../../utils/pipelineResolve';
import { getSessionChannel } from '../../utils/launchChannel';
import { errorMessage } from '../../utils/jsonValue';
import { useBookStore } from '../../stores/useBookStore';
import { useInterfaceMode } from '../../hooks/useInterfaceMode';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { cn } from '@/lib/utils';
import { AlertCircle, GitBranch, Loader2, Sparkles } from 'lucide-react';

/** Канал прогона новой книги: продолжение запускается по пайплайну или прямо через API. */
type ContinuationChannel = Exclude<GenerationChannel, 'external'>;

interface ContinuationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Книга-источник: жанр и стиль копируются, саммари становится синопсисом. */
  sourceBook: Book | null;
  /** Текст саммари (актуальная сводка из диалога саммари либо собранная по книге). */
  summaryText?: string;
  /** Книга создана: выбрать её и (опционально) запустить генерацию. */
  onCreated: (book: Book, options: { startGeneration: boolean }) => void;
}

/**
 * Диалог «Продолжение цикла»: создаёт новую книгу из завершённого произведения —
 * синопсис заполняется саммари, стиль и жанр копируются, провенанс фиксируется в
 * `seriesId`/`continuedFrom`. Автозапуск генерации доступен при настроенном ключе.
 */
export const ContinuationDialog: React.FC<ContinuationDialogProps> = ({
  open,
  onOpenChange,
  sourceBook,
  summaryText,
  onCreated,
}) => {
  const { showAi } = useInterfaceMode();
  const hasKey = hasActiveApiKey();

  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<BookKind>('book');
  const [targetChapterCount, setTargetChapterCount] = useState(10);
  const [channel, setChannel] = useState<ContinuationChannel>('pipeline');
  const [startGeneration, setStartGeneration] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Свежие поля источника для префилла: сама книга — новый объект на каждое
  // обновление стора, поэтому эффект зависит только от её id, а значения читает
  // из ref (иначе уже введённое название сбрасывалось бы на каждой перерисовке).
  const sourceBookRef = useRef<Book | null>(sourceBook);
  useEffect(() => {
    sourceBookRef.current = sourceBook;
  }, [sourceBook]);

  // Префилл под открытие: продолжение уже названо, стиль и объём берутся у источника.
  useEffect(() => {
    const source = sourceBookRef.current;
    if (!open || !source) return;
    setTitle(`${source.title} — продолжение`);
    setKind(source.kind === 'story' ? 'story' : 'book');
    setTargetChapterCount(source.generationConfig?.targetChapterCount ?? 10);
    // Канал от шва: сессия зоны («работаю через API» / «через чат»), иначе
    // провенанс книги. «Пайплайн» означает «как настроено». Без ключа API не
    // предлагаем — книга не должна создаваться с заведомо неработающим каналом.
    const session = getSessionChannel();
    const wantsApi =
      session !== 'pipeline' ? session === 'api' : source.generationConfig?.channel === 'api';
    // Без ИИ не предлагаем API-канал: продолжение создаётся как обычная
    // авторская книга, текст её пишет сам автор.
    setChannel(!showAi ? 'pipeline' : wantsApi && hasActiveApiKey() ? 'api' : 'pipeline');
    setStartGeneration(false);
    setIsCreating(false);
    setError(null);
  }, [open, sourceBook?.id, showAi]);

  const handleCreate = async () => {
    if (!sourceBook) return;
    setIsCreating(true);
    setError(null);
    try {
      const created = useBookStore.getState().createContinuationBook(sourceBook, {
        title,
        kind,
        targetChapterCount,
        channel: showAi ? channel : 'pipeline',
        summary: summaryText,
      });
      if (!created) {
        setError('Не удалось создать книгу-продолжение.');
        return;
      }
      // Выбор книги асинхронный: продолжение стартует уже по открытому документу.
      await useBookStore.getState().selectBook(created.id);
      onCreated(created, { startGeneration: showAi && startGeneration && hasKey });
    } catch (e: unknown) {
      setError(errorMessage(e, 'Не удалось создать книгу-продолжение.'));
    } finally {
      setIsCreating(false);
    }
  };

  const channelOption = (value: ContinuationChannel, label: string, hint: string) => (
    <button
      key={value}
      type="button"
      onClick={() => setChannel(value)}
      aria-pressed={channel === value}
      className={cn(
        'rounded-2xl border p-3 text-left transition-colors',
        channel === value
          ? 'border-primary/25 bg-primary/10 dark:border-primary/30 dark:bg-primary/15'
          : 'border-zinc-200 hover:border-zinc-300 dark:border-zinc-800'
      )}
    >
      <span className="block text-xs font-semibold text-zinc-800 dark:text-zinc-100">{label}</span>
      <span className="mt-0.5 block text-2xs leading-snug text-muted-foreground">{hint}</span>
    </button>
  );

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="xl"
      icon={<GitBranch className="h-5 w-5" />}
      title="Продолжение цикла"
      description="Новая книга из завершённого произведения: стиль сохраняется, синопсис заполняется саммари"
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} className="rounded-xl text-xs">
            Отмена
          </Button>
          <Button
            onClick={() => void handleCreate()}
            disabled={isCreating || !sourceBook || !title.trim()}
            className="gap-1.5 rounded-xl bg-primary text-xs font-semibold text-primary-foreground hover:bg-primary/90"
          >
            {isCreating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <GitBranch className="h-3.5 w-3.5" />}
            Создать книгу
          </Button>
        </>
      }
    >
      {error && (
        <div className="mb-4 flex items-start gap-2 rounded-2xl border border-danger/25 bg-danger/10 p-3 text-xs text-danger dark:border-danger/30 dark:bg-danger/15 dark:text-danger">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
          <span className="min-w-0 break-words">{error}</span>
        </div>
      )}

      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="continuation-title" className="text-xs font-semibold text-zinc-600 dark:text-muted-foreground">
            Название
          </Label>
          <Input
            id="continuation-title"
            value={title}
            onChange={e => setTitle(e.target.value)}
            className="rounded-xl text-sm"
          />
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs font-semibold text-zinc-600 dark:text-muted-foreground">Тип проекта</Label>
          <div className="grid grid-cols-2 gap-2">
            {(['book', 'story'] as BookKind[]).map(value => (
              <button
                key={value}
                type="button"
                onClick={() => setKind(value)}
                aria-pressed={kind === value}
                className={cn(
                  'rounded-2xl border p-2.5 text-xs font-semibold transition-colors',
                  kind === value
                    ? 'border-primary/25 bg-primary/10 text-primary dark:border-primary/30 dark:bg-primary/15 dark:text-primary'
                    : 'border-zinc-200 text-zinc-600 hover:border-zinc-300 dark:border-zinc-800 dark:text-zinc-300'
                )}
              >
                {value === 'book' ? 'Книга' : 'Рассказ'}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label
            htmlFor="continuation-chapters"
            className="text-xs font-semibold text-zinc-600 dark:text-muted-foreground"
          >
            Целевое число глав
          </Label>
          <Input
            id="continuation-chapters"
            type="number"
            min={1}
            max={200}
            value={targetChapterCount}
            onChange={e =>
              setTargetChapterCount(Math.max(1, Math.min(200, parseInt(e.target.value, 10) || 1)))
            }
            className="w-24 rounded-xl text-sm tabular-nums"
          />
        </div>

        {showAi && (
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-zinc-600 dark:text-muted-foreground">Канал генерации</Label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {channelOption('pipeline', 'По пайплайну', 'У каждого этапа свой режим, как настроено.')}
              {channelOption('api', 'Через API', 'Все этапы идут прямо в API-провайдера.')}
            </div>
          </div>
        )}

        <div className="rounded-2xl border border-zinc-200 bg-zinc-50 p-3 text-2xs leading-snug text-muted-foreground dark:border-zinc-800 dark:bg-zinc-900/50">
          {showAi && <Sparkles className="mr-1 inline h-3.5 w-3.5 text-primary" />}
          Синопсис новой книги будет заполнен саммари; стиль, жанр и целевая аудитория скопированы у
          «{sourceBook?.title || 'источника'}».
        </div>

        {!showAi && (
          <p className="rounded-2xl border border-zinc-200 p-3 text-2xs leading-snug text-muted-foreground dark:border-zinc-800">
            Помощники не подключены — продолжение создаётся как отдельная книга, а текст вы напишете
            сами. Синопсис уже заполнен саммари; его можно править после создания.
          </p>
        )}

        {showAi && (
        <label className="flex items-start gap-2.5 rounded-2xl border border-zinc-200 p-3 dark:border-zinc-800">
          <Checkbox
            checked={startGeneration}
            disabled={!hasKey}
            onCheckedChange={v => setStartGeneration(v === true)}
            className="mt-0.5"
          />
          <span className="text-xs text-zinc-700 dark:text-zinc-300">
            Сразу запустить генерацию
            <span className="block text-2xs text-muted-foreground">
              {hasKey
                ? 'После создания откроется рабочая зона и начнётся непрерывный прогон.'
                : 'Недоступно: настройте ключ API активного провайдера.'}
            </span>
          </span>
        </label>
        )}
      </div>
    </ModalShell>
  );
};
