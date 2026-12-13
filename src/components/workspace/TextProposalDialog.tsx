// icon-allow-file: `IDEAS` законно повторяется — сегмент полосы и заголовок
// блока называют одну и ту же вещь; это один смысл, а не два.
import React, { useEffect, useMemo, useState } from 'react';
import { Book } from '../../types/book';
import { extractSceneMetadata, normalizeMetaText } from '../../utils/proseCleaner';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { Checkbox } from '../ui/checkbox';
import { RadioGroup, RadioGroupItem } from '../ui/radio-group';
import { Label } from '../ui/label';
import { SegmentedControl } from '../ui/segmented-control';
import {
  ACTIVITY,
  ADD,
  AI_GENERATE,
  ARROW_RIGHT,
  CLOCK,
  CLOSE,
  CONFIRM,
  IDEAS,
  LOCATION,
  READER,
  SUMMARY,
} from '../icons/semantics';

interface TextProposalDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agentName: string;
  proposedText: string;
  currentText: string;
  chapterTitle: string;
  book: Book;
  summary?: string;
  continuationSuggestions?: string[];
  onReplace: () => void;
  onAppend: () => void;
  onAccept: () => void;
  onReject: () => void;
  /** Сделать выбранную (одну) идею планом следующей главы. */
  onUseIdeaForNextChapter?: (idea: string) => void;
  /** Добавить отмеченные идеи в план текущей главы. */
  onAddIdeasToCurrentPlan?: (ideas: string[]) => void;
}

export const TextProposalDialog: React.FC<TextProposalDialogProps> = ({
  open,
  onOpenChange,
  agentName,
  proposedText,
  currentText,
  chapterTitle,
  book,
  summary,
  continuationSuggestions,
  onReplace,
  onAppend,
  onAccept,
  onReject,
  onUseIdeaForNextChapter,
  onAddIdeasToCurrentPlan,
}) => {
  type ProposalView = 'proposed' | 'current' | 'summary';
  const [activeView, setActiveView] = useState<ProposalView>('proposed');
  const [checkedIdeas, setCheckedIdeas] = useState<Set<number>>(new Set());
  const [nextIdeaIndex, setNextIdeaIndex] = useState<string>('');

  // При открытии диалога с новой подборкой идей — по умолчанию отмечены все.
  useEffect(() => {
    if (!open) return;
    const count = continuationSuggestions?.length || 0;
    setCheckedIdeas(new Set(Array.from({ length: count }, (_, i) => i)));
    setNextIdeaIndex(count > 0 ? '0' : '');
  }, [open, continuationSuggestions]);

  // BUG-1: страховочная нормализация при рендере — убираем ведущие `:`/`-`/`•`/нумерацию.
  const ideas = (continuationSuggestions || []).map(normalizeMetaText);
  const hasIdeaActions = ideas.length > 0 && (!!onUseIdeaForNextChapter || !!onAddIdeasToCurrentPlan);

  const toggleIdea = (index: number) => {
    setCheckedIdeas(prev => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const handleAddToCurrentPlan = () => {
    const selected = ideas.filter((_, i) => checkedIdeas.has(i));
    if (selected.length > 0) onAddIdeasToCurrentPlan?.(selected);
  };

  const handleUseForNextChapter = () => {
    const idx = Number(nextIdeaIndex);
    if (Number.isInteger(idx) && ideas[idx]) {
      onUseIdeaForNextChapter?.(ideas[idx]);
    }
  };

  const metadata = useMemo(() => {
    return extractSceneMetadata(proposedText, book);
  }, [proposedText, book]);

  const currentWords = currentText?.trim() ? currentText.trim().split(/\s+/).length : 0;
  const proposedWords = metadata.wordCount;
  const diffWords = proposedWords - currentWords;
  const hasExistingContent = currentText?.trim().length > 0;
  const estMinutes = Math.max(1, Math.round(proposedWords / 200));

  const getToneBadgeColor = (tone: string) => {
    switch (tone) {
      case 'Напряженный':
        return 'bg-warning/10 text-warning dark:bg-warning/15 dark:text-warning';
      case 'Драматический':
        return 'bg-danger/10 text-danger dark:bg-danger/15 dark:text-danger';
      case 'Динамичный':
        return 'bg-primary/10 text-primary dark:bg-primary/15 dark:text-primary';
      case 'Загадочный':
        return 'bg-primary/10 text-primary dark:bg-primary/15 dark:text-primary';
      default:
        return 'bg-zinc-100 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-300';
    }
  };

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      icon={<AI_GENERATE className="h-5 w-5" />}
      title={`Предложение текста от: ${agentName}`}
      description={`Глава: ${chapterTitle}`}
      padded={false}
      size="4xl"
      bodyClassName="flex flex-col gap-4 p-6"
      footer={
        <div className="flex w-full flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between [&>button]:shrink-0">
          <Button
            variant="ghost"
            onClick={onReject}
            className="rounded-xl text-xs gap-1.5 text-muted-foreground hover:text-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <CLOSE className="w-4 h-4" />
            <span>Отклонить предложение</span>
          </Button>

          <div className="flex flex-wrap items-center justify-end gap-2 [&>button]:shrink-0">
            {hasExistingContent ? (
              <>
                <Button
                  variant="outline"
                  onClick={onAppend}
                  className="rounded-xl text-xs gap-1.5 border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  <ADD className="w-3.5 h-3.5 text-primary" />
                  <span>Дописать в конец главы</span>
                </Button>

                <Button
                  onClick={onReplace}
                  className="rounded-xl text-xs gap-1.5 bg-primary hover:bg-primary/90 text-primary-foreground font-medium shadow-sm"
                >
                  <CONFIRM className="w-4 h-4" />
                  <span>Заменить текущий текст</span>
                </Button>
              </>
            ) : (
              <Button
                onClick={onAccept}
                className="rounded-xl text-xs gap-1.5 bg-primary hover:bg-primary/90 text-primary-foreground font-medium shadow-sm px-5"
              >
                <CONFIRM className="w-4 h-4" />
                <span>Принять текст главы</span>
              </Button>
            )}
          </div>
        </div>
      }
    >
        {/* Метрики объёма и метаданные сцены — строкой в теле, а не третьей
            шапкой: имя диалога печатает `ModalShell`, и вторая полоса заголовка
            над первой читалась как ещё один заголовок. */}
        <div className="space-y-3 border-b border-zinc-200/80 pb-4 dark:border-zinc-800">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 rounded-2xl bg-zinc-100 px-3 py-1.5 text-xs dark:bg-zinc-800/80">
              <span>
                Слов: <strong className="text-zinc-800 dark:text-zinc-200">{proposedWords}</strong>
              </span>
              {hasExistingContent && (
                <span
                  className={`text-2xs font-semibold ${
                    diffWords >= 0 ? 'text-success' : 'text-danger'
                  }`}
                >
                  ({diffWords >= 0 ? `+${diffWords}` : diffWords})
                </span>
              )}
              <span className="text-zinc-300 dark:text-zinc-600">•</span>
              <CLOCK className="h-3.5 w-3.5 text-muted-foreground" />
              <span>~{estMinutes} мин.</span>
            </div>

            {/* Индикатор саммари и предложений продолжения */}
            {(summary || (continuationSuggestions && continuationSuggestions.length > 0)) && (
              <Badge variant="success" size="sm">
                <SUMMARY />
                Саммари и идеи продолжения готовы
              </Badge>
            )}
          </div>

          {/* Плашка обнаруженных метаданных сцены */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Тон сцены */}
            <Badge className={`text-xs rounded-xl px-2.5 py-0.5 border-0 ${getToneBadgeColor(metadata.estimatedTone)}`}>
              <ACTIVITY className="w-3.5 h-3.5 mr-1" />
              {metadata.estimatedTone}
            </Badge>

            {/* Персонажи */}
            {metadata.charactersFound.length > 0 ? (
              <div className="flex items-center gap-1">
                <READER className="w-3.5 h-3.5 text-primary ml-1" />
                {metadata.charactersFound.map(c => (
                  <Badge
                    key={c.id}
                    variant="outline"
                    className="text-2xs rounded-lg px-2 py-0 bg-primary/10 dark:bg-primary/15 text-primary dark:text-primary border-primary/25 dark:border-primary/30"
                  >
                    {c.name}
                  </Badge>
                ))}
              </div>
            ) : (
              <span className="text-2xs text-muted-foreground">Персонажи Библии явно не названы</span>
            )}

            {/* Локации */}
            {metadata.locationsFound.length > 0 && (
              <div className="flex items-center gap-1 ml-1">
                <LOCATION className="w-3.5 h-3.5 text-warning" />
                {metadata.locationsFound.map(l => (
                  <Badge
                    key={l.id}
                    variant="outline"
                    className="text-2xs rounded-lg px-2 py-0 bg-warning/10 dark:bg-warning/15 text-warning dark:text-warning border-warning/25 dark:border-warning/30"
                  >
                    {l.name}
                  </Badge>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Переключатель вкладок просмотра — `SegmentedControl`, а не полоса из
            `<button>` на месте: вторая сборка табов обходила страж и теряла
            `aria-pressed` и состояния. */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SegmentedControl<ProposalView>
            value={activeView}
            onChange={setActiveView}
            ariaLabel="Что показать: сгенерированный текст, текущий текст, итоги"
            size="sm"
            testId="text-proposal-views"
            options={[
              {
                id: 'proposed',
                label: 'Сгенерированный текст',
                count: `${proposedWords} сл.`,
                testId: 'text-proposal-view-proposed',
              },
              ...(hasExistingContent
                ? [
                    {
                      id: 'current' as ProposalView,
                      label: 'Текущий текст главы',
                      count: `${currentWords} сл.`,
                      testId: 'text-proposal-view-current',
                    },
                  ]
                : []),
              ...(summary || (continuationSuggestions && continuationSuggestions.length > 0)
                ? [
                    {
                      id: 'summary' as ProposalView,
                      label: 'Итоги и идеи',
                      icon: <IDEAS className="h-3.5 w-3.5" />,
                      count: continuationSuggestions?.length || 0,
                      testId: 'text-proposal-view-summary',
                    },
                  ]
                : []),
            ]}
          />

          <span className="hidden text-2xs text-muted-foreground sm:inline">
            При принятии текст и ориентиры для следующей главы будут сохранены
          </span>
        </div>

        {/* Просмотр содержимого в зависимости от выбранного таба */}
        <div className="flex-1 my-2 overflow-y-auto max-h-[50vh] p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 text-sm">
          {activeView === 'proposed' && (
            <div className="font-serif leading-relaxed whitespace-pre-wrap select-text">
              {proposedText}
            </div>
          )}

          {activeView === 'current' && (
            <div className="font-serif leading-relaxed whitespace-pre-wrap select-text">
              {currentText}
            </div>
          )}

          {activeView === 'summary' && (
            <div className="space-y-4">
              {summary && (
                <div className="p-3.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-1">
                  <div className="text-xs font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
                    <SUMMARY className="w-3.5 h-3.5 text-primary" />
                    <span>Саммари событий главы (для мостика к следующей главе):</span>
                  </div>
                  <p className="text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed italic">
                    «{normalizeMetaText(summary)}»
                  </p>
                </div>
              )}

              {ideas.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
                      <IDEAS className="w-3.5 h-3.5 text-warning" />
                      <span>Предложенные варианты развития сюжета ({ideas.length}):</span>
                    </div>
                    <span className="text-2xs text-muted-foreground">Отметьте нужные для переноса в план</span>
                  </div>

                  <RadioGroup value={nextIdeaIndex} onValueChange={setNextIdeaIndex} className="space-y-2">
                    {ideas.map((sug, i) => {
                      const isChecked = checkedIdeas.has(i);
                      return (
                        <div
                          key={i}
                          className={`flex items-start gap-3 p-3 rounded-xl bg-white dark:bg-zinc-900 border text-xs leading-relaxed shadow-sm transition-colors ${
                            isChecked
                              ? 'border-warning/25 dark:border-warning/30'
                              : 'border-zinc-200/80 dark:border-zinc-800'
                          }`}
                        >
                          <Checkbox
                            checked={isChecked}
                            onCheckedChange={() => toggleIdea(i)}
                            className="mt-0.5 shrink-0"
                            aria-label={`Отметить идею ${i + 1}`}
                          />
                          <div className="flex-1 min-w-0 text-zinc-800 dark:text-zinc-200">
                            <span className="font-bold text-warning mr-2">#{i + 1}</span>
                            {sug}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                            <RadioGroupItem value={String(i)} id={`next-idea-${i}`} />
                            <Label
                              htmlFor={`next-idea-${i}`}
                              className="text-2xs text-muted-foreground cursor-pointer whitespace-nowrap"
                            >
                              в след. главу
                            </Label>
                          </div>
                        </div>
                      );
                    })}
                  </RadioGroup>

                  {hasIdeaActions && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {onAddIdeasToCurrentPlan && (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={checkedIdeas.size === 0}
                          onClick={handleAddToCurrentPlan}
                          className="rounded-xl text-xs gap-1.5 border-warning/25 dark:border-warning/30 text-warning dark:text-warning"
                        >
                          <ADD className="w-3.5 h-3.5" />
                          <span>В план текущей главы ({checkedIdeas.size})</span>
                        </Button>
                      )}
                      {onUseIdeaForNextChapter && (
                        <Button
                          size="sm"
                          disabled={nextIdeaIndex === '' || !ideas[Number(nextIdeaIndex)]}
                          onClick={handleUseForNextChapter}
                          className="rounded-xl text-xs gap-1.5 bg-warning hover:bg-warning/90 text-warning-foreground"
                        >
                          <ARROW_RIGHT className="w-3.5 h-3.5" />
                          <span>Сделать планом следующей главы</span>
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

    </ModalShell>
  );
};
