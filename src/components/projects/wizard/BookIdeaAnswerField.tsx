import React from 'react';
import { Wand2 } from 'lucide-react';
import { Button } from '../../ui/button';
import { Textarea } from '../../ui/textarea';
import { useAutoParse } from '../../../hooks/useAutoParse';
import { parseBookIdeaText } from '../../../agents/runner';
import { hasBookIdeaContent, type BookIdeaNormalization } from '../../../utils/bookIdea';
import { describeIdeaCoverage } from '../../../utils/bookIdeaBrief';

export interface BookIdeaAnswerFieldProps {
  /** Ответ внешнего чата; живёт в состоянии диалога. */
  response: string;
  onResponseChange: (value: string) => void;
  /** Нормализованный результат последнего разбора (или `null`). */
  result: BookIdeaNormalization | null;
  onParsed: (result: BookIdeaNormalization) => void;
  /** Жанры Библиотеки: тот же фильтр, что у API-канала. */
  knownGenres: string[];
}

/**
 * Поле ответа внешнего чата в диалоге «Придумать с ИИ».
 *
 * Кнопки «разобрать» как обязательного шага больше нет: разбор запускается сам
 * по вставке и с паузой после набора (`useAutoParse`). Кнопка остаётся —
 * «Разобрать заново» — и активна всегда: причина, по которой текст не
 * разобрался, видна строкой состояния, а не заблокированной кнопкой.
 */
export const BookIdeaAnswerField: React.FC<BookIdeaAnswerFieldProps> = ({
  response,
  onResponseChange,
  result,
  onParsed,
  knownGenres,
}) => {
  const { parsed, pending, parseNow, handlePaste } = useAutoParse({
    text: response,
    parse: text => parseBookIdeaText(text, knownGenres),
    onParsed,
  });

  const coverage = result ? describeIdeaCoverage(result.value) : null;
  const recognized = Boolean(result && hasBookIdeaContent(result.value));

  const status = !response.trim()
    ? 'Вставьте ответ — он разберётся сам: сразу после вставки и с паузой после набора.'
    : recognized && coverage
      ? `Распознано ${coverage.recognized} из ${coverage.total}${
          coverage.missing.length > 0 ? ` · не хватает: ${coverage.missing.join(', ')}` : ''
        }`
      : 'Ответ пока не разбирается — нужен JSON по шаблону.';

  return (
    <section className="space-y-2">
      <Textarea
        value={response}
        onPaste={handlePaste}
        onChange={event => onResponseChange(event.target.value)}
        rows={5}
        placeholder="Вставьте JSON-ответ из чата — он разберётся сам"
        data-testid="book-idea-response"
        className="resize-y rounded-2xl font-mono text-2xs leading-relaxed"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          variant={pending ? 'default' : 'outline'}
          size="sm"
          onClick={parseNow}
          data-testid="book-idea-parse"
          className="gap-1.5 rounded-xl text-xs"
        >
          <Wand2 className="h-3.5 w-3.5" />
          {parsed ? 'Разобрать заново' : 'Разобрать'}
        </Button>
        <p
          data-testid="book-idea-parse-status"
          aria-live="polite"
          className={`min-w-0 text-2xs leading-snug ${
            recognized ? 'text-success dark:text-success' : 'text-muted-foreground dark:text-zinc-400'
          }`}
        >
          {status}
        </p>
      </div>
    </section>
  );
};
