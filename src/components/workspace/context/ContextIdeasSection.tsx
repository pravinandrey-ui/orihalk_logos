import React, { useState } from 'react';
import { ArrowRight, Lightbulb, ListPlus, MessagesSquare, Plus } from 'lucide-react';
import type { Chapter } from '../../../types/book';
import { Button } from '../../ui/button';
import { Checkbox } from '../../ui/checkbox';
import { Textarea } from '../../ui/textarea';
import { EmptyRow } from '../../ui/empty-row';
import { cn } from '@/lib/utils';
import { emitAppCommand } from '../../../utils/commandBus';
import { useBookStore } from '../../../stores/useBookStore';
import { ideaKey, type IdeaForWork } from '../../../utils/chapterIdeas';
import { CLOSE } from '../../icons/semantics';

interface ContextIdeasSectionProps {
  chapter: Chapter;
  nextChapter: Chapter | null;
  /**
   * Идеи главы из обоих источников: подсказки модели и свои идеи автора
   * (`utils/chapterIdeas.ideaSourcesOf`). Порядок и дедуп — там же.
   */
  ideas: IdeaForWork[];
  /**
   * Выбор — по тексту идеи, а не по индексу: добавление или удаление строки
   * сдвигало бы индексы, и «В работу» уводил бы не те идеи.
   */
  selected: Set<string>;
  onToggle: (text: string) => void;
  /** Идеи, уже взятые в работу планом следующей главы. */
  inWork: Set<string>;
  onCarryNext: () => void;
  onCarryCurrent: () => void;
  /** Постоянный вход в «Паспорт главы в чате» (внешний канал). */
  metaChatEnabled: boolean;
}

/**
 * «Идеи для продолжения» — раздел правой области.
 *
 * Два источника идей в одном списке: подсказки модели (`continuationSuggestions`,
 * их пишет паспорт главы) и свои идеи автора (`authorIdeas`, паспорт их не
 * трогает). Свои помечены бейджем «моя» и удаляются крестиком, а перенос в
 * работу у обоих один — `Chapter.ideasInWork`, из которого планировщик получает
 * блок `[ИДЕИ В РАБОТУ (из главы N)]`.
 *
 * Идея, взятая в работу, помечается по **факту главы-источника**
 * (`Chapter.ideasInWork`), поэтому бейдж переживает перезагрузку и ручной
 * перенос, а не живёт до первого рендера.
 */
export const ContextIdeasSection: React.FC<ContextIdeasSectionProps> = ({
  chapter,
  nextChapter,
  ideas,
  selected,
  onToggle,
  inWork,
  onCarryNext,
  onCarryCurrent,
  metaChatEnabled,
}) => {
  const addAuthorIdea = useBookStore(state => state.addAuthorIdea);
  const removeAuthorIdea = useBookStore(state => state.removeAuthorIdea);
  const [draft, setDraft] = useState('');

  const selectedCount = ideas.filter(idea => selected.has(ideaKey(idea.text))).length;

  const submit = () => {
    const text = draft.trim();
    if (!text) return;
    addAuthorIdea(chapter.id, text);
    setDraft('');
  };

  const addForm = (
    <div className="space-y-1.5">
      <Textarea
        value={draft}
        onChange={event => setDraft(event.target.value)}
        onKeyDown={event => {
          // Enter остаётся переносом строки: длинная идея не должна
          // вместо этого отправляться. Добавление — явный Cmd/Ctrl+Enter
          // или кнопка.
          if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return;
          event.preventDefault();
          submit();
        }}
        aria-label="Своя идея"
        data-testid="author-idea-input"
        placeholder="Своя идея для следующей главы"
        rows={3}
        className="w-full resize-y rounded-xl border-border bg-card text-xs leading-relaxed text-zinc-800 placeholder:text-muted-foreground focus-visible:border-primary dark:bg-card dark:text-zinc-100"
      />
      <p className="text-2xs leading-snug text-muted-foreground">
        Enter — новая строка · Cmd/Ctrl+Enter — добавить идею
      </p>
      <div className="flex justify-end">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!draft.trim()}
          onClick={submit}
          data-testid="author-idea-add"
          className="h-8 shrink-0 rounded-xl border-zinc-200 text-xs dark:border-zinc-800"
        >
          Добавить
        </Button>
      </div>
    </div>
  );

  const metaChatEntry = metaChatEnabled && (
    <EmptyRow
      icon={MessagesSquare}
      testId="chapter-meta-chat-entry"
      action="открыть"
      onClick={() => emitAppCommand({ type: 'open-chapter-meta-chat', chapterId: chapter.id })}
    >
      Паспорт главы в чате · название, итог, идеи
    </EmptyRow>
  );

  if (ideas.length === 0) {
    return (
      <div className="space-y-2.5">
        <EmptyRow icon={Lightbulb} testId="context-ideas-empty">
          Идей от модели пока нет — можно вписать свою
        </EmptyRow>
        {addForm}
        {metaChatEntry}
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <p className="text-2xs leading-snug text-muted-foreground">
        Отмеченное уйдёт планировщику следующей главы блоком «идеи в работу» — в текст плана
        ничего не дописывается.
      </p>

      <div className="space-y-2">
        {ideas.map((idea, i) => {
          const key = ideaKey(idea.text);
          const checked = selected.has(key);
          return (
            <div
              key={key}
              data-testid={idea.author ? 'author-idea-row' : 'idea-row'}
              className={cn(
                'flex items-start gap-2.5 rounded-lg p-2.5 transition-colors',
                checked
                  ? 'bg-zinc-50 dark:bg-zinc-800/40'
                  : 'bg-white hover:bg-zinc-50 dark:bg-transparent dark:hover:bg-zinc-800/30'
              )}
            >
              <Checkbox
                checked={checked}
                onCheckedChange={() => onToggle(idea.text)}
                aria-label={`Взять идею ${i + 1} в работу`}
                className="mt-0.5 shrink-0"
              />
              <span className="min-w-0 flex-1 space-y-1">
                <span className="block break-words text-xs leading-relaxed text-zinc-700 [overflow-wrap:anywhere] dark:text-zinc-300">
                  <span className="mr-1.5 font-bold text-warning dark:text-warning">#{i + 1}</span>
                  {idea.text}
                  {idea.author && (
                    <span
                      data-testid="author-idea-badge"
                      className="ml-1.5 inline-block w-fit rounded-full bg-primary/10 px-1.5 py-0.5 align-middle text-2xs font-semibold text-primary dark:bg-primary/15"
                    >
                      моя
                    </span>
                  )}
                </span>
                {inWork.has(idea.text) && (
                  <span
                    data-testid="idea-in-work-badge"
                    className="inline-block w-fit rounded-full bg-zinc-100 px-1.5 py-0.5 text-2xs font-semibold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
                  >
                    в работе · глава {chapter.number + 1}
                  </span>
                )}
              </span>
              {idea.author && (
                <button
                  type="button"
                  onClick={() => removeAuthorIdea(chapter.id, idea.text)}
                  aria-label={`Убрать свою идею ${i + 1}`}
                  data-testid="author-idea-remove"
                  className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-zinc-200/70 hover:text-zinc-900 dark:hover:bg-zinc-700/60 dark:hover:text-zinc-100"
                >
                  <CLOSE className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {addForm}

      <div className="space-y-1.5 pt-1">
        <Button
          size="sm"
          disabled={selectedCount === 0}
          onClick={onCarryNext}
          className="h-9 w-full gap-1.5 rounded-xl bg-primary text-xs font-semibold text-primary-foreground hover:bg-primary/90"
        >
          {nextChapter ? (
            <>
              <ArrowRight className="h-3.5 w-3.5" />
              В работу → план главы {nextChapter.number} ({selectedCount})
            </>
          ) : (
            <>
              <Plus className="h-3.5 w-3.5" />
              Создать главу {chapter.number + 1} ({selectedCount})
            </>
          )}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={selectedCount === 0}
          onClick={onCarryCurrent}
          className="h-8 w-full gap-1.5 rounded-xl border-zinc-200 text-xs dark:border-zinc-800"
        >
          <ListPlus className="h-3.5 w-3.5 text-primary" />
          Добавить в план текущей главы ({selectedCount})
        </Button>
      </div>

      {metaChatEntry}
    </div>
  );
};
