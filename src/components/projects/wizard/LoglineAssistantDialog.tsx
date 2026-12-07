import { useMemo, useState, type FC } from 'react';
import { Check, Wand2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog';
import { Button } from '../../ui/button';
import { ChatPromptBlock } from '../../external/ChatPromptBlock';
import { Textarea } from '../../ui/textarea';
import { estimateTokensForExternal } from '../../../utils/externalPrompt';
import { workTypeProfile } from '../../../data/workTypes';
import type { BookKind } from '../../../types/book';

/**
 * Лёгкий ассистент логлайна: промпт → внешний чат → улучшенный логлайн.
 *
 * Это не бриф шага «Запуск»: здесь только логлайн, без структуры книги, поэтому
 * промпт короткий и живёт рядом со своей формой.
 */
export const LoglineAssistantDialog: FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  kind: BookKind;
  synopsis: string;
  genres: string[];
  tone: string;
  /** Улучшенный логлайн возвращается в форму мастера. */
  onApply: (logline: string) => void;
}> = ({ open, onOpenChange, title, kind, synopsis, genres, tone, onApply }) => {
  const [draft, setDraft] = useState('');

  const prompt = useMemo(() => {
    const profile = workTypeProfile(kind);
    const genreList = genres.length > 0 ? genres.join(', ') : 'не задан';
    return [
      'Ты — литературный редактор. Помоги улучшить логлайн произведения.',
      '',
      `Тип: ${profile.label.toLowerCase()}`,
      `Название: ${title.trim() || 'без названия'}`,
      `Жанр: ${genreList}`,
      `Текущий логлайн: ${synopsis.trim() || 'пока не сформулирован'}`,
      tone ? `Тон и стиль: ${tone}` : '',
      '',
      'Предложи 2–3 варианта логлайна (2–4 предложения каждый): главный герой, конфликт',
      'и ставка. Затем дай лучший вариант отдельным абзацем без пояснений.',
    ]
      .filter(Boolean)
      .join('\n');
  }, [title, kind, synopsis, genres, tone]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl rounded-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Wand2 className="h-4 w-4 text-primary" />
            Проработать логлайн во внешнем чате
          </DialogTitle>
          <DialogDescription className="text-xs">
            Скопируйте промпт в любой чат (DeepSeek, Алиса, ChatGPT), затем вставьте
            улучшенный логлайн обратно.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <ChatPromptBlock
            prompt={prompt}
            label="Шаг 1. Промпт для чата"
            tokens={estimateTokensForExternal(prompt)}
            testId="logline-prompt-block"
            promptTestId="logline-prompt"
          />

          <div className="space-y-1.5">
            <span className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
              Шаг 2. Улучшенный логлайн
            </span>
            <Textarea
              value={draft}
              onChange={event => setDraft(event.target.value)}
              rows={5}
              placeholder="Вставьте ответ чата — из него можно взять итоговый логлайн."
              className="rounded-xl text-xs leading-relaxed"
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => onOpenChange(false)}
              className="rounded-xl text-xs text-muted-foreground"
            >
              Отмена
            </Button>
            <Button
              disabled={!draft.trim()}
              onClick={() => {
                onApply(draft.trim());
                setDraft('');
                onOpenChange(false);
              }}
              className="gap-1.5 rounded-xl bg-primary text-xs text-primary-foreground hover:bg-primary/90"
            >
              <Check className="h-3.5 w-3.5" /> Применить как логлайн
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
