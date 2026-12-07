import React, { useEffect, useState } from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Textarea } from '../ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { EPIGRAPH_LIMITS } from '../../types/chapter';
import type { Chapter } from '../../types/book';
import { cn } from '@/lib/utils';
import { Pencil } from 'lucide-react';
import { NO_AUTOFILL_PROPS } from '../ui/fieldSemantics';

/**
 * Эпиграф главы: **показ** внутри полотна текста и **диалог правки** из рейла.
 *
 * Что изменилось и почему:
 *
 *  1. Кнопка «Добавить эпиграф» ушла из-под заголовка главы. Пока эпиграфа нет,
 *     в рабочей области о нём ничего не напоминает: тихая строка над текстом
 *     занимала место ради действия, которое нужно раз в жизни главы. Добавить
 *     эпиграф теперь можно инструментом `#` в рейле редактора (иконка цитаты).
 *  2. Готовый эпиграф рендерится **внутри** полотна текста — через `leading`
 *     редактора. Раньше он стоял отдельной фиксированной зоной над рамкой и не
 *     уезжал при прокрутке, хотя читается как первая строка главы. Теперь он
 *     листается вместе с абзацами.
 *  3. Правка — маленьким «изменить» при наведении на сам эпиграф, а не формой,
 *     разворачивающейся прямо над текстом. Форма в диалоге не двигает абзацы.
 *
 * Почему эпиграф — поле `Chapter.epigraph`, а не разметка `> …` в начале тела:
 * разметку пришлось бы вырезать на каждом шаге (подсчёт слов, промпты, выгрузка),
 * а правка «первого абзаца» ломала бы эпиграф. Запись — только
 * `setChapterEpigraph`: он нормализует (обрезка, лимиты, пустой текст = снятие).
 */

/** Показ эпиграфа в полотне текста. Нет эпиграфа — нет и разметки. */
export const ChapterEpigraphDisplay: React.FC<{
  chapter: Chapter;
  onEdit: () => void;
  className?: string;
}> = ({ chapter, onEdit, className }) => {
  const epigraph = chapter.epigraph;
  if (!epigraph?.text) return null;

  return (
    <div className={cn('shrink-0 pb-3', className)} data-testid="chapter-epigraph">
      <div className="group relative rounded-xl border-l-2 border-primary/40 py-1 pl-3 pr-8">
        <p className="whitespace-pre-line font-serif text-sm leading-relaxed text-zinc-600 italic dark:text-zinc-300">
          {epigraph.text}
        </p>
        {epigraph.source ? (
          <footer
            className="mt-1 text-right text-2xs text-muted-foreground"
            data-testid="chapter-epigraph-source"
          >
            — {epigraph.source}
          </footer>
        ) : null}
        <Button
          variant="ghost"
          size="sm"
          onClick={onEdit}
          aria-label="Изменить эпиграф"
          data-testid="chapter-epigraph-edit"
          className="absolute right-0 top-0 h-7 w-7 rounded-lg p-0 text-muted-foreground opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100"
        >
          <Pencil className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
};

/** Диалог правки: текст + источник. Пустой текст снимает эпиграф. */
export const ChapterEpigraphDialog: React.FC<{
  chapter: Chapter;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}> = ({ chapter, open, onOpenChange }) => {
  const setChapterEpigraph = useBookStore(state => state.setChapterEpigraph);
  const epigraph = chapter.epigraph;
  const [text, setText] = useState(epigraph?.text ?? '');
  const [source, setSource] = useState(epigraph?.source ?? '');

  // Диалог открывается заново — поля берут актуальное состояние книги
  // (эпиграф мог измениться откатом версии или агентом).
  useEffect(() => {
    if (!open) return;
    setText(chapter.epigraph?.text ?? '');
    setSource(chapter.epigraph?.source ?? '');
  }, [open, chapter.id, chapter.epigraph?.text, chapter.epigraph?.source]);

  const commit = () => {
    const nextText = text.trim();
    const nextSource = source.trim();
    setChapterEpigraph(
      chapter.id,
      nextText ? { text: nextText, source: nextSource || undefined } : null
    );
    onOpenChange(false);
  };

  const remove = () => {
    setChapterEpigraph(chapter.id, null);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="w-[calc(100vw-2rem)] max-w-lg rounded-2xl sm:w-full"
        data-testid="chapter-epigraph-form"
      >
        <DialogHeader>
          <DialogTitle className="text-base">Эпиграф главы</DialogTitle>
          <DialogDescription className="text-xs">
            Одна-две строки перед текстом. Пустой текст снимает эпиграф.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <Textarea
            autoFocus
            value={text}
            onChange={event => setText(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Escape') onOpenChange(false);
            }}
            rows={3}
            maxLength={EPIGRAPH_LIMITS.text}
            placeholder="Текст эпиграфа — одна-две строки"
            aria-label="Текст эпиграфа"
            data-testid="chapter-epigraph-text"
            className="min-h-[72px] rounded-xl font-serif text-sm leading-relaxed"
          />
          <Input
            {...NO_AUTOFILL_PROPS}
            name="chapter-epigraph-source"
            value={source}
            onChange={event => setSource(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter') {
                event.preventDefault();
                commit();
              }
              if (event.key === 'Escape') onOpenChange(false);
            }}
            maxLength={EPIGRAPH_LIMITS.source}
            placeholder="— Автор"
            aria-label="Подпись эпиграфа"
            data-testid="chapter-epigraph-source-input"
            className="h-9 rounded-xl text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-2xs tabular-nums text-muted-foreground">
            {text.length} из {EPIGRAPH_LIMITS.text}
          </span>
          <div className="flex items-center gap-1.5">
            {epigraph ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={remove}
                data-testid="chapter-epigraph-remove"
                className="h-8 rounded-lg text-2xs text-muted-foreground hover:text-danger"
              >
                Убрать
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onOpenChange(false)}
              data-testid="chapter-epigraph-cancel"
              className="h-8 rounded-lg text-2xs text-muted-foreground"
            >
              Отмена
            </Button>
            <Button
              size="sm"
              onClick={commit}
              data-testid="chapter-epigraph-save"
              className="h-8 rounded-lg px-3 text-2xs"
            >
              Сохранить
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
