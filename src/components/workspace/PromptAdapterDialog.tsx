import React, { useMemo, useState } from 'react';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Textarea } from '../ui/textarea';
import { Label } from '../ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select';
import { useAgentConfigs } from '../../stores/useAgentConfigs';
import {
  canAdaptPrompts,
  describeNonAdaptableAgents,
  estimatePromptAdapterCost,
  filterAdaptableAgents,
  PROMPT_ADAPTER_BLOCKED_REASON,
  runPromptAdapter,
} from '../../agents/runner';
import { resolveRunStages } from '../../utils/pipelineResolve';
import { launchAgentChannel } from '../../utils/launchChannel';
import { getErrorMessage } from '../../utils/errors';
import type { Book } from '../../types/book';
import { AlertTriangle, CheckCircle2, Loader2, Sparkles } from 'lucide-react';
import { formatExactTokens, formatTokens, sourceLabel } from '../../utils/tokenFormat';
import { PromptAdapterDiff, type PromptAdapterResult } from './PromptAdapterDiff';
import { PromptAdapterChatAssist } from './PromptAdapterChatAssist';
import { SegmentedControl } from '../ui/segmented-control';
import { Note } from '../ui/note';
import { useBackgroundTasksStore } from '../../stores/useBackgroundTasksStore';
import { emitAppCommand } from '../../utils/commandBus';
import { showActionToast } from '../../utils/toast';

type AdapterScope = 'all' | 'pipeline' | 'custom';

/** Канал адаптации: API-провайдер или внешний чат (выбор автора, не книги). */
type AdapterChannel = 'api' | 'external';

export interface PromptAdapterDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  book: Book;
  /** Применение выбранных override'ов: id агента → новый systemPrompt. */
  onApply: (overrides: Record<string, string>) => void;
}

/**
 * Диалог адаптации промптов под открытую книгу: выбор агентов → запуск
 * `runPromptAdapter` → diff «до/после» → применение выбранных override'ов.
 * Служебные (meta) агенты исключены — их адаптировать нечего; агенты со строгой
 * JSON-схемой исключены тоже (`filterAdaptableAgents`) — их промпт переписывать
 * нельзя, а неактивный чекбокс читался бы как баг.
 */
export const PromptAdapterDialog: React.FC<PromptAdapterDialogProps> = ({
  open,
  onOpenChange,
  book,
  onApply,
}) => {
  const configs = useAgentConfigs(book);
  // У сборника набор задаёт дисциплину рассказов: адаптация недоступна, диалог
  // открывается объяснением, а не списком агентов (предикат тот же, что у раннера).
  const blocked = !canAdaptPrompts(book);

  const candidateAgents = useMemo(
    () => Object.values(configs).filter(a => !a.meta),
    [configs]
  );
  const allAgents = useMemo(() => filterAdaptableAgents(candidateAgents), [candidateAgents]);
  // Кого не адаптируем и почему — имена из фактического состава, один текст с чатом.
  const nonAdaptableNote = useMemo(
    () => describeNonAdaptableAgents(candidateAgents),
    [candidateAgents]
  );
  const builtInIds = useMemo(
    () => allAgents.filter(a => a.builtIn).map(a => a.id),
    [allAgents]
  );
  // «Только пайплайн» не может предложить заблокированного агента: список этапов
  // пересекается с адаптируемым составом диалога.
  const pipelineIds = useMemo(() => {
    const allowed = new Set(allAgents.map(a => a.id));
    const stages = new Set(resolveRunStages(book).map(s => s.agentId));
    return Array.from(stages).filter(id => allowed.has(id));
  }, [book, allAgents]);

  const [scope, setScope] = useState<AdapterScope>('all');
  const [selected, setSelected] = useState<string[]>(builtInIds);
  // Канал выбирает автор: стартовое значение — от шва (сессия рабочей зоны →
  // провенанс → настройка), в книгу не пишется, как и у ручного запуска этапа.
  // Переключатель в этом же диалоге сильнее — он и есть «иное в этом месте».
  const [channel, setChannel] = useState<AdapterChannel>(() =>
    launchAgentChannel(book, 'promptAdapter')
  );
  // Режим правок по якорям — безопасный путь по умолчанию: модель не может
  // потерять служебные разделы, а сборку делает приложение.
  const [patchMode, setPatchMode] = useState(true);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<PromptAdapterResult | null>(null);
  /**
   * Книга, для которой получен `result`. Прогон фоновый: автор может
   * переключить книгу, а диалог остаётся смонтированным — применять чужой
   * результат к новой книге нельзя.
   */
  const [resultBookId, setResultBookId] = useState<string | null>(null);
  const [applyChecked, setApplyChecked] = useState<Record<string, boolean>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const startTask = useBackgroundTasksStore(state => state.start);
  const progressTask = useBackgroundTasksStore(state => state.progress);
  const finishTask = useBackgroundTasksStore(state => state.finish);
  const failTask = useBackgroundTasksStore(state => state.fail);
  const foreignResult = !!result && resultBookId !== null && resultBookId !== book.id;

  const selectedAgents = useMemo(
    () => allAgents.filter(a => selected.includes(a.id)),
    [allAgents, selected]
  );
  const estimate = useMemo(() => estimatePromptAdapterCost(selectedAgents), [selectedAgents]);

  const applyScope = (next: AdapterScope) => {
    setScope(next);
    setResult(null);
    setError(null);
    if (next === 'all') setSelected(builtInIds);
    else if (next === 'pipeline') setSelected(pipelineIds);
    // 'custom' — оставляем текущий набор, пользователь правит чекбоксами.
  };

  const toggleAgent = (id: string) => {
    setScope('custom');
    setResult(null);
    setSelected(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const handleRun = async () => {
    if (selectedAgents.length === 0) return;
    setRunning(true);
    setError(null);
    setResult(null);
    // Прогон — фоновая задача: модалку можно закрыть, индикатор в шапке покажет
    // работу, а «Открыть» из тоста приведёт обратно в «Детали → Агенты».
    const taskId = startTask({
      kind: 'prompt-adapter',
      title: 'Адаптер промптов',
      bookId: book.id,
      progress: { done: 0, total: selectedAgents.length, label: 'агентов' },
    });
    try {
      const adapted = await runPromptAdapter(book, selectedAgents, { patchMode });
      const adaptedCount = Object.keys(adapted).length;
      setResult(adapted);
      setResultBookId(book.id);
      setApplyChecked(Object.fromEntries(Object.keys(adapted).map(id => [id, true] as const)));
      progressTask(taskId, {
        done: selectedAgents.length,
        total: selectedAgents.length,
        label: 'агентов',
      });
      finishTask(taskId, {
        summary: `адаптировано ${adaptedCount} из ${selectedAgents.length}`,
        payload: { bookId: book.id, result: adapted },
      });
      showActionToast(`Адаптер промптов: адаптировано ${adaptedCount} из ${selectedAgents.length}`, {
        actionLabel: 'Открыть',
        onAction: () => emitAppCommand({ type: 'open-agent-tab', tab: 'agents' }),
      });
    } catch (e) {
      const message = getErrorMessage(e) || 'Не удалось адаптировать промпты';
      setError(message);
      failTask(taskId, message);
    } finally {
      setRunning(false);
    }
  };

  const selectedIds = selectedAgents.map(a => a.id);
  const skippedIds = result ? selectedIds.filter(id => !result[id]) : [];
  const appliedCount = result
    ? selectedIds.filter(id => result[id] && applyChecked[id]).length
    : 0;

  const handleApply = () => {
    // Применяем только к своей книге: результат мог быть получен до переключения.
    if (!result || foreignResult) return;
    const overrides: Record<string, string> = {};
    for (const id of selectedIds) {
      const entry = result[id];
      if (entry && applyChecked[id]) overrides[id] = entry.systemPrompt;
    }
    if (Object.keys(overrides).length === 0) return;
    onApply(overrides);
    onOpenChange(false);
  };

  const expanded = expandedId ? result?.[expandedId] : undefined;
  const expandedAgent = expandedId ? allAgents.find(a => a.id === expandedId) : undefined;

  const footer = blocked ? (
    <div className="flex w-full items-center justify-end gap-2">
      <Button variant="outline" className="rounded-xl" onClick={() => onOpenChange(false)}>
        Закрыть
      </Button>
    </div>
  ) : (
    <div className="flex w-full flex-wrap items-center justify-end gap-2 [&>button]:shrink-0">
      <Button variant="outline" className="rounded-xl" onClick={() => onOpenChange(false)}>
        Отмена
      </Button>
      <Button
        className="gap-1.5 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90"
        disabled={appliedCount === 0 || foreignResult}
        onClick={handleApply}
      >
        <CheckCircle2 className="h-4 w-4" /> Применить выбранное ({appliedCount})
      </Button>
    </div>
  );

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="4xl"
      icon={<Sparkles className="h-5 w-5" />}
      title={`Адаптация промптов под книгу «${book.title}»`}
      description={
        blocked
          ? 'Этот тип произведения держит дисциплину промптами набора — адаптация к нему не применяется.'
          : 'Мета-агент перепишет системные промпты под жанр, тон и замысел книги. Результат короче 80% исходного не принимается: агент остаётся с прежним промптом.'
      }
      footer={footer}
    >
      {blocked ? (
        <Note tone="attention" testId="prompt-adapter-blocked" className="text-xs">
          {PROMPT_ADAPTER_BLOCKED_REASON}
        </Note>
      ) : (
        <div className="space-y-5">
          {/* 1. Выбор агентов */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                Кого адаптировать
              </Label>
              <Select value={scope} onValueChange={v => applyScope(v as AdapterScope)}>
                <SelectTrigger className="h-8 w-[200px] rounded-xl text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-xl">
                  <SelectItem value="all" className="text-xs">Все встроенные</SelectItem>
                  <SelectItem value="pipeline" className="text-xs">Только пайплайн</SelectItem>
                  <SelectItem value="custom" className="text-xs">Выбрать вручную</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {nonAdaptableNote && (
              <p
                data-testid="prompt-adapter-excluded"
                className="rounded-xl border border-zinc-200/80 bg-zinc-50 px-3 py-2 text-2xs leading-relaxed text-muted-foreground dark:border-zinc-800 dark:bg-zinc-900/60"
              >
                {nonAdaptableNote}
              </p>
            )}

            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {allAgents.map(agent => (
                <label
                  key={agent.id}
                  className="flex cursor-pointer items-start gap-2 rounded-xl border border-zinc-200/80 p-2.5 text-xs transition-colors hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-800/50"
                >
                  <Checkbox
                    checked={selected.includes(agent.id)}
                    onCheckedChange={() => toggleAgent(agent.id)}
                    className="mt-0.5 shrink-0"
                  />
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-zinc-800 dark:text-zinc-100">
                      {agent.name}
                    </span>
                    <span className="block truncate text-2xs text-muted-foreground">
                      {agent.role}
                    </span>
                  </span>
                </label>
              ))}
            </div>

            {/* Оценка — только в токенах и только «по верхней границе»: денег в
                приложении нет, а точность зависит от тарифа провайдера. */}
            <p
              className="rounded-xl bg-zinc-50 px-3 py-2 text-2xs text-muted-foreground dark:bg-zinc-900/60"
              title={`≈ ${formatExactTokens(estimate.approxInputTokens)} ${sourceLabel('input')} + ${formatExactTokens(estimate.approxOutputTokens)} ${sourceLabel('output')}`}
            >
              ≈ {estimate.calls} вызов(а), ориентировочно{' '}
              {formatTokens(estimate.approxInputTokens + estimate.approxOutputTokens)} токенов по
              верхней границе · выбрано агентов: {selectedAgents.length}
            </p>
          </section>

          {/* 2. Запуск: канал выбирает автор — API или внешний чат. */}
          <section className="space-y-3 border-t border-zinc-100 pt-4 dark:border-zinc-800">
            <label
              data-testid="adapter-patch-mode"
              className="flex cursor-pointer items-start gap-2 rounded-xl border border-zinc-200/80 p-2.5 text-xs transition-colors hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-800/50"
            >
              <Checkbox
                checked={patchMode}
                onCheckedChange={value => {
                  setPatchMode(value === true);
                  setResult(null);
                }}
                className="mt-0.5 shrink-0"
              />
              <span className="min-w-0">
                <span className="block font-medium text-zinc-800 dark:text-zinc-100">
                  Собирать промпт из правок
                </span>
                <span className="block text-2xs leading-relaxed text-muted-foreground">
                  Модель присылает только изменённые места — остальной текст остаётся дословным.
                  Если правка не найдёт свой фрагмент, промпт этого агента попросим заново целиком.
                </span>
              </span>
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                Как адаптировать
              </Label>
              <SegmentedControl
                value={channel}
                onChange={setChannel}
                ariaLabel="Канал адаптации промптов"
                size="sm"
                options={[
                  { id: 'api' as AdapterChannel, label: 'API', testId: 'adapter-channel-api' },
                  {
                    id: 'external' as AdapterChannel,
                    label: 'Внешний чат',
                    testId: 'adapter-channel-external',
                  },
                ]}
              />
            </div>

            {foreignResult && (
              <Note tone="attention" testId="prompt-adapter-foreign-result" className="text-2xs">
                Это результат для другой книги — применить его здесь нельзя. Вернитесь к той
                книге или запустите адаптацию заново.
              </Note>
            )}

            {channel === 'api' ? (
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  onClick={handleRun}
                  disabled={running || selectedAgents.length === 0}
                  className="gap-1.5 rounded-xl bg-primary text-xs text-primary-foreground hover:bg-primary/90"
                >
                  {running ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  {running ? 'Адаптирую…' : 'Запустить адаптацию'}
                </Button>
                {running && (
                  <span className="text-2xs text-muted-foreground">
                    Один пакетный вызов. При сбое — последовательно по одному агенту.
                  </span>
                )}
                {error && (
                  <span className="flex items-center gap-1.5 text-2xs text-danger">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> {error}
                  </span>
                )}
              </div>
            ) : (
              <PromptAdapterChatAssist
                book={book}
                agents={selectedAgents}
                patchMode={patchMode}
                result={result}
                onResult={next => {
                  setResult(next);
                  setResultBookId(book.id);
                  setApplyChecked(
                    Object.fromEntries(Object.keys(next).map(id => [id, true] as const))
                  );
                }}
              />
            )}

            {channel === 'external' && Object.keys(result ?? {}).length === 0 && (
              <Note tone="note">
                Чат отвечает JSON — тот же, что вернул бы API. Ниже появится сравнение
                «до/после», как после запуска через API.
              </Note>
            )}
          </section>

          {/* 3. Diff-таблица */}
          {result && (
            <PromptAdapterDiff
              agents={allAgents}
              selectedIds={selectedIds}
              result={result}
              skippedIds={skippedIds}
              applyChecked={applyChecked}
              onToggleApply={(id, value) => setApplyChecked(prev => ({ ...prev, [id]: value }))}
              onExpand={setExpandedId}
            />
          )}
        </div>
      )}

      {/* Полноэкранная модалка «до/после» */}
      {expanded && expandedId && (
        <ModalShell
          open={!!expanded}
          onOpenChange={next => {
            if (!next) setExpandedId(null);
          }}
          size="4xl"
          title={expandedAgent?.name || 'Промпт'}
          description="Полные версии «до» и «после» — можно сравнить и вернуться назад."
        >
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                Было
              </Label>
              <Textarea
                readOnly
                value={expandedAgent?.systemPrompt || ''}
                className="h-[50vh] resize-none rounded-2xl bg-zinc-50 font-mono text-2xs leading-relaxed dark:bg-zinc-950/50"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                Стало
              </Label>
              <Textarea
                readOnly
                value={expanded.systemPrompt}
                className="h-[50vh] resize-none rounded-2xl bg-zinc-50 font-mono text-2xs leading-relaxed dark:bg-zinc-950/50"
              />
            </div>
          </div>
        </ModalShell>
      )}
    </ModalShell>
  );
};
