import React from 'react';
import { Download, Sparkles, Loader2 } from 'lucide-react';
import { Button } from '../ui/button';
import { CopyButton } from '../ui/copy-button';
import { Textarea } from '../ui/textarea';
import { cn } from '@/lib/utils';
import type { BookCover, CoverPromptSource } from '../../types/cover';
import { downloadFile, slugifyTitle } from '../../utils/exportHelpers';
import type { Book } from '../../types/book';

const SOURCE_LABEL: Record<CoverPromptSource, string> = {
  ai: 'ИИ',
  manual: 'вручную',
  template: 'шаблон',
};

interface CoverPromptPanelProps {
  cover: BookCover;
  book: Book;
  onChange: (patch: Partial<BookCover>) => void;
  /** Собрать промпт: детерминированный шаблон или агент (ИИ). */
  onCollect: (mode: 'template' | 'ai') => void;
  collecting: boolean;
  /** Пояснение к последней сборке: что именно произошло. */
  notice?: string | null;
}

/**
 * Блок «Промпт» диалога обложки: текст заказа, негативный промпт, источник и
 * выгрузка.
 *
 * Формулировки честные: приложение **не генерирует** картинку, оно готовит
 * промпт для генератора изображений. Иначе автор ждёт картинку, которой не
 * будет, и считает, что кнопка «не работает».
 */
export const CoverPromptPanel: React.FC<CoverPromptPanelProps> = ({
  cover,
  book,
  onChange,
  onCollect,
  collecting,
  notice,
}) => {
  const prompt = cover.prompt ?? '';
  const negative = cover.negativePrompt ?? '';

  return (
    <section className="space-y-2" data-testid="cover-prompt-panel">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
          Промпт для генератора изображений
        </h3>
        <div className="flex items-center gap-1.5">
          {cover.promptSource && (
            <span
              data-testid="cover-prompt-source"
              className="rounded-full bg-zinc-100 px-1.5 py-0.5 text-2xs font-semibold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
            >
              {SOURCE_LABEL[cover.promptSource]}
            </span>
          )}
          <Button
            size="sm"
            variant="outline"
            data-testid="cover-collect-template"
            disabled={collecting}
            onClick={() => onCollect('template')}
            className="h-7 gap-1 rounded-lg px-2 text-2xs"
          >
            По шаблону
          </Button>
          <Button
            size="sm"
            variant="default"
            data-testid="cover-collect-ai"
            disabled={collecting}
            onClick={() => onCollect('ai')}
            className="h-7 gap-1 rounded-lg px-2 text-2xs"
          >
            {collecting ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Sparkles className="h-3 w-3" />
            )}
            С ИИ
          </Button>
        </div>
      </header>

      <Textarea
        value={prompt}
        data-testid="cover-prompt-input"
        onChange={event => onChange({ prompt: event.target.value, promptSource: 'manual' })}
        placeholder="Кадр, свет, палитра, манера — то, что вы вставите в свой генератор изображений"
        className="min-h-[92px] rounded-xl text-xs leading-relaxed"
      />
      <Textarea
        value={negative}
        data-testid="cover-negative-prompt-input"
        onChange={event => onChange({ negativePrompt: event.target.value, promptSource: 'manual' })}
        placeholder="Негативный промпт: чего в кадре быть не должно"
        className="min-h-[52px] rounded-xl text-xs leading-relaxed"
      />

      <div className="flex flex-wrap items-center gap-1.5">
        <CopyButton text={prompt} disabled={!prompt} testId="cover-copy-prompt" />
        <Button
          size="sm"
          variant="outline"
          data-testid="cover-download-prompt"
          disabled={!prompt}
          onClick={() =>
            downloadFile(
              `${prompt}\n\nНегативный промпт: ${negative || '—'}\n`,
              `${slugifyTitle(book)}-cover-prompt.txt`,
              'text/plain'
            )
          }
          className="h-7 gap-1 rounded-lg px-2 text-2xs"
        >
          <Download className="h-3 w-3" />
          Скачать .txt
        </Button>
      </div>

      <p className={cn('text-2xs leading-relaxed text-muted-foreground')}>
        Вставьте промпт в свой генератор изображений и загрузите результат сюда — приложение картинки
        не генерирует.
      </p>
      {notice && (
        <p data-testid="cover-prompt-notice" className="text-2xs leading-relaxed text-primary">
          {notice}
        </p>
      )}
    </section>
  );
};
