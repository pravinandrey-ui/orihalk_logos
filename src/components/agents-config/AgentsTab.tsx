import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useAgentStore } from '../../stores/useAgentStore';
import { useBookStore } from '../../stores/useBookStore';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { AgentId } from '../../types/agent';
import type { PromptSetId } from '../../agents/prompts/sets';
import { getPromptSetDefaults } from '../../agents/prompts/sets';
import { resolvePromptSetId, suggestedPromptSetId } from '../../data/workTypes';
import { resolveEffectivePipeline, withPromptOverrides } from '../../utils/pipelineResolve';
import { getAdaptedAgentIds } from '../../utils/bookPipeline';
import { showActionToast, showSuccess } from '../../utils/toast';
import { askConfirm } from '../../utils/confirmAction';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { PromptSetSwitcher } from './PromptSetSwitcher';
import { BookPromptSetSection } from './BookPromptSetSection';
import { SubTabHeader } from './SubTabHeader';
import { AgentTiles } from './AgentTiles';
import { AgentCreateForm } from './AgentCreateForm';
import { AgentPromptEditor } from './AgentPromptEditor';
import { ServiceAgentsSection } from './ServiceAgentsSection';
import { PromptAdapterDialog } from '../workspace/PromptAdapterDialog';
import { Bot, Plus, RotateCcw, Sparkles } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';

export interface AgentsTabProps {
  promptSet: PromptSetId;
  onPromptSetChange: (id: PromptSetId) => void;
  selectedAgentId: AgentId;
  onSelectAgent: (id: AgentId) => void;
  /** «К пайплайнам» из плашки адаптации и тоста. */
  onOpenPipelines: () => void;
}

/**
 * Вкладка «Агенты» раздела «Детали» — сетка плиток и редактор под ней.
 *
 * Раскладка сверху вниз, одна колонка контента (никакого `master-detail`):
 * набор промптов → плашка адаптации → «Команда» плитками в две колонки →
 * свёрнутые «Служебные» такой же сеткой → редактор полной ширины.
 *
 * Почему редактор уехал под сетку: две колонки плиток с описаниями требуют
 * ширины, а в колонке `lg:col-span-3` (≈288px) плитка была бы 140px и описание в
 * ней не читалось. Плата — прокрутка, поэтому выбор плитки подводит редактор в
 * видимую область (`scrollIntoView`, как `ChapterPlanEditor` по `focusSignal`).
 */
export const AgentsTab: React.FC<AgentsTabProps> = ({
  promptSet,
  onPromptSetChange,
  selectedAgentId,
  onSelectAgent,
  onOpenPipelines,
}) => {
  const configs = useAgentStore(state => state.configsBySet[promptSet]);
  const configsBySet = useAgentStore(state => state.configsBySet);
  const copySetEdits = useAgentStore(state => state.copySetEdits);
  const defaultsOutdated = useAgentStore(state => state.defaultsOutdatedBySet[promptSet]);
  const dismissDefaultsUpdate = useAgentStore(state => state.dismissDefaultsUpdate);
  const applyNewDefaults = useAgentStore(state => state.applyNewDefaults);
  const currentBook = useBookStore(state => state.currentBook);
  const setBookPromptSet = useBookStore(state => state.setBookPromptSet);
  const setBookPipeline = useBookStore(state => state.setBookPipeline);
  const hasKeyForProvider = useSettingsStore(state => state.hasKeyForProvider);
  const defaultProvider = useSettingsStore(state => state.settings.defaultProvider);

  const [isAdapterOpen, setIsAdapterOpen] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const editorRef = useRef<HTMLDivElement>(null);

  /** Набор самой книги — запись в документ, а не переключение просмотра. */
  const bookSetId: PromptSetId = currentBook ? resolvePromptSetId(currentBook) : 'base';
  const bookSetLocked = currentBook?.kind === 'collection';
  const suggestedSetId = currentBook ? suggestedPromptSetId(currentBook) : undefined;
  const hasKey = hasKeyForProvider(defaultProvider);

  /**
   * Свои правки базового набора есть? Тогда переезд книги на жанровый набор
   * оставит их в стороне — показываем инлайн-подсказку с копированием.
   */
  const baseSetHasEdits = useMemo(() => {
    const defaults = getPromptSetDefaults('base');
    const base = configsBySet.base;
    return Object.keys(defaults).some(id => {
      const config = base[id];
      const fallback = defaults[id];
      if (!config || !fallback) return false;
      return (
        config.systemPrompt !== fallback.systemPrompt ||
        config.temperature !== fallback.temperature
      );
    });
  }, [configsBySet.base]);

  const agentIds = Object.keys(configs);
  const currentAgent = configs[selectedAgentId] || configs[agentIds[0]];

  // «Команда» — агенты для пользователя; «служебные» — внутренние тех-агенты
  // (архитектор книги, адаптер промптов, компактор Библии), помеченные `meta`.
  const teamIds = agentIds.filter(id => !configs[id].meta);
  const serviceIds = agentIds.filter(id => configs[id].meta);

  // Адаптация живёт в пайплайне книги — статус пересчитывается автоматически.
  const adaptedAgentIds = useMemo(() => getAdaptedAgentIds(currentBook), [currentBook]);
  const adaptedCount = teamIds.filter(id => adaptedAgentIds.has(id)).length;

  // Выбор плитки подводит редактор в видимую область: он живёт под сеткой, и
  // иначе нажатие на верхнюю плитку не показывало бы никакого следствия.
  const previousSelection = useRef<AgentId>(selectedAgentId);
  useEffect(() => {
    if (previousSelection.current === selectedAgentId) return;
    previousSelection.current = selectedAgentId;
    editorRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selectedAgentId]);

  /**
   * Применяет адаптированные промпты к пайплайну книги. Авто-материализует
   * per-book пайплайн: `book.pipeline ?? resolveEffectivePipeline(book)` — так
   * адаптация работает и для книг на глобальном пресете.
   */
  const applyAdaptation = (overrides: Record<string, string>) => {
    if (!currentBook) return;
    const base = currentBook.pipeline ?? resolveEffectivePipeline(currentBook);
    setBookPipeline(withPromptOverrides(base, overrides));
    showActionToast('Промпты адаптированы под книгу', {
      actionLabel: 'К пайплайнам',
      description: 'Свои промпты можно сбросить в конструкторе пайплайнов.',
      onAction: onOpenPipelines,
    });
  };

  /** Снять все per-book override промптов — книга возвращается к общим промптам. */
  const resetAdaptation = () => {
    if (!currentBook?.pipeline) return;
    const pipeline = currentBook.pipeline;
    const stages = pipeline.stages.map(stage => {
      if (!stage.systemPromptOverride) return stage;
      const next = { ...stage };
      delete next.systemPromptOverride;
      return next;
    });
    setBookPipeline({ ...pipeline, stages });
    showSuccess('Адаптация промптов сброшена');
  };

  /** Сброс встроенных промптов к новым стандартным версиям. */
  const applyNewDefaultsConfirmed = async () => {
    const confirmed = await askConfirm({
      title: 'Перейти на стандартные промпты?',
      description:
        'Встроенные промпты будут заменены новыми стандартными версиями. Сохранённые вами правки этих промптов исчезнут.',
      confirmLabel: 'К стандартным промптам',
      danger: true,
    });
    if (confirmed) applyNewDefaults(promptSet);
  };

  return (
    <>
      {/* «Агенты» — такая же под-вкладка, как остальные три: строка-описание
          отвечает на «что здесь делают», а не повторяет имя таба. */}
      <SubTabHeader
        icon={Bot}
        title="Агенты"
        hint="Тексты агентов набора: команда, служебные и редактор промпта"
        testId="agents-header"
      />

      {defaultsOutdated && (
        <div className="flex flex-col justify-between gap-3 rounded-2xl border border-zinc-200 border-l-4 border-l-primary bg-zinc-50 p-4 dark:border-zinc-800 dark:border-l-primary dark:bg-zinc-800/40 sm:flex-row sm:items-center">
          <div className="flex items-start gap-2.5 text-xs text-primary dark:text-primary">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span>
              <strong>Доступны обновлённые стандартные промпты.</strong> Ваши сохранённые промпты
              не тронуты. Сбросить встроенные к новым стандартам?
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => dismissDefaultsUpdate(promptSet)}
              className="rounded-xl text-xs"
            >
              Оставить мои
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                void applyNewDefaultsConfirmed();
              }}
              className="gap-1.5 rounded-xl text-xs"
            >
              <RotateCcw className="w-3.5 h-3.5" /> К стандартным промптам
            </Button>
          </div>
        </div>
      )}

      {/* Два раздела одной карточки: «что я редактирую» и «на чём работает
          книга». Это разные записи — просмотр и документ, — поэтому у каждого
          свой заголовок и своя сноска о последствиях. */}
      <div className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-3 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <PromptSetSwitcher promptSet={promptSet} onChange={onPromptSetChange} />

        <BookPromptSetSection
          hasBook={!!currentBook}
          bookTitle={currentBook?.title}
          bookSetId={bookSetId}
          locked={bookSetLocked}
          suggestedSetId={suggestedSetId}
          showBaseEdits={promptSet === bookSetId && baseSetHasEdits}
          onChange={setBookPromptSet}
          onCopyBaseEdits={() => copySetEdits('base', bookSetId)}
        />
      </div>

      {/* Плашка адаптации: видна, когда промпты переопределены под книгу. */}
      {adaptedCount > 0 && currentBook && (
        <div className="space-y-2 rounded-2xl border border-zinc-200 border-l-4 border-l-primary bg-zinc-50 p-3 dark:border-zinc-800 dark:border-l-primary dark:bg-zinc-800/40">
          <div className="flex items-start gap-2 text-2xs leading-snug text-primary dark:text-primary">
            <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary dark:text-primary" />
            <span>
              Промпты адаптированы под книгу «{currentBook.title}» — {adaptedCount}{' '}
              {adaptedCount === 1 ? 'агент' : 'агентов'}.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={resetAdaptation}
              className="h-7 gap-1 rounded-lg border-primary/20 text-2xs text-primary hover:bg-primary/10 hover:text-primary dark:border-primary/30 dark:text-primary dark:hover:bg-primary/10 dark:hover:text-primary"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Сбросить адаптацию
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={onOpenPipelines}
              className="h-7 rounded-lg text-2xs text-muted-foreground hover:text-zinc-800 dark:hover:text-zinc-200"
            >
              К пайплайнам
            </Button>
          </div>
        </div>
      )}

      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
              Команда
            </span>
            <span className="font-mono text-2xs text-muted-foreground">{teamIds.length}</span>
            {adaptedCount > 0 && (
              <Badge variant="accent" size="sm">
                {adaptedCount} адаптировано
              </Badge>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setIsCreating(v => !v)}
              data-testid="agents-create"
              className="h-7 gap-1 rounded-lg text-2xs"
            >
              <Plus className="h-3.5 w-3.5" /> Создать агента
            </Button>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex shrink-0">
                  <Button
                    size="sm"
                    disabled={!currentBook || !hasKey}
                    onClick={() => setIsAdapterOpen(true)}
                    className="h-7 gap-1.5 rounded-lg px-2 text-2xs"
                  >
                    <Sparkles className="h-3.5 w-3.5" /> Адаптировать
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="max-w-[240px] text-xs leading-relaxed">
                {!currentBook
                  ? 'Откройте книгу'
                  : !hasKey
                    ? 'Настройте ключ API'
                    : `Перепишет системные промпты агентов под книгу «${currentBook.title}»`}
              </TooltipContent>
            </Tooltip>
          </div>
        </div>

        {isCreating && (
          <AgentCreateForm
            promptSet={promptSet}
            onCreated={id => {
              onSelectAgent(id);
              setIsCreating(false);
            }}
            onClose={() => setIsCreating(false)}
          />
        )}

        <AgentTiles
          ids={teamIds}
          configs={configs}
          selectedAgentId={selectedAgentId}
          onSelect={onSelectAgent}
          adaptedAgentIds={adaptedAgentIds}
        />
      </div>

      {/* «Служебные» — внутренние тех-агенты. Свёрнуты по умолчанию. */}
      <ServiceAgentsSection
        ids={serviceIds}
        selectedAgentId={selectedAgentId}
        renderTiles={() => (
          <AgentTiles
            ids={serviceIds}
            configs={configs}
            selectedAgentId={selectedAgentId}
            onSelect={onSelectAgent}
            adaptedAgentIds={adaptedAgentIds}
            showServiceBadge={false}
          />
        )}
      />

      {/* Редактор промпта — полной ширины под сеткой; выбор плитки подводит его. */}
      <div ref={editorRef} className="scroll-mt-4">
        {currentAgent && (
          <AgentPromptEditor
            agent={currentAgent}
            promptSet={promptSet}
            onRemoved={() => onSelectAgent('outliner')}
          />
        )}
      </div>

      {/* Диалог смонтирован всегда: прогон адаптации фоновый, и закрытие не
          должно стирать состояние — иначе «идёт» и прошлый результат терялись
          бы вместе с размонтированием. `open` только показывает/скрывает. */}
      {currentBook && (
        <PromptAdapterDialog
          open={isAdapterOpen}
          onOpenChange={setIsAdapterOpen}
          book={currentBook}
          onApply={applyAdaptation}
        />
      )}
    </>
  );
};
