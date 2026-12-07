import React from 'react';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { countLabel, wordsLabel } from '../../utils/pluralize';
import type { ReplannedChapter } from '../../hooks/continuousStartPlan';
import { AlertTriangle, Play } from 'lucide-react';

interface ChapterReplanDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Главы с текстом в диапазоне прогона (уже отфильтрованы). */
  chapters: ReplannedChapter[];
  /** Подтверждение: план этих глав соберётся заново, прогон стартует. */
  onConfirm: () => void;
}

/**
 * Подтверждение пересборки плана написанных глав.
 *
 * Раньше старт ниже фронтира был только серой подсказкой, и автор мог молча
 * потерять план главы, которую уже писал. Здесь прямой вопрос со списком: номер,
 * название и объём — решение принимается по факту.
 *
 * Обещание честное в обе стороны: план заменяется (его собирает этап «План»),
 * готовый текст — нет (этап «Текст» пропускает главы с текстом, ревизия их тоже
 * не трогает). Поэтому диалог и не обещает «перезаписи текста», которой не
 * будет: сначала собери план, потом пиши.
 *
 * Пустые главы в диапазоне работают как обычно и в список не попадают.
 */
export const ChapterReplanDialog: React.FC<ChapterReplanDialogProps> = ({
  open,
  onOpenChange,
  chapters,
  onConfirm,
}) => (
  <ModalShell
    open={open}
    onOpenChange={onOpenChange}
    size="sm"
    icon={<AlertTriangle className="h-5 w-5" />}
    iconTone="warning"
    title={`Пересобрать план: ${countLabel(chapters.length, ['глава', 'главы', 'глав'])} с текстом?`}
    description="План этих глав заменится, готовый текст останется"
    footer={
      <>
        <Button variant="outline" onClick={() => onOpenChange(false)} className="rounded-xl text-xs">
          Отмена
        </Button>
        <Button
          onClick={onConfirm}
          data-testid="chapter-replan-confirm"
          className="gap-1.5 rounded-xl bg-primary text-xs font-semibold text-primary-foreground shadow-sm hover:bg-primary/90"
        >
          <Play className="h-3.5 w-3.5" />
          Пересобрать и запустить
        </Button>
      </>
    }
  >
    <div className="space-y-3 text-xs leading-relaxed text-zinc-600 dark:text-muted-foreground">
      <ul className="space-y-1" data-testid="chapter-replan-list">
        {chapters.map(chapter => (
          <li
            key={chapter.number}
            className="flex items-baseline justify-between gap-2 rounded-xl bg-zinc-50 px-2.5 py-1.5 dark:bg-zinc-800/50"
          >
            <span className="min-w-0 truncate">
              <span className="tabular-nums text-muted-foreground">{chapter.number} ·</span>{' '}
              <span className="font-medium text-zinc-800 dark:text-zinc-200">{chapter.title}</span>
            </span>
            <span className="shrink-0 text-2xs tabular-nums text-muted-foreground">
              {wordsLabel(chapter.words)}
            </span>
          </li>
        ))}
      </ul>
      <p>
        План этих глав соберётся заново — прежний план заменится, на это уйдут токены. Готовый текст
        останется: этап «Текст» пропускает главы, где текст уже есть.
      </p>
    </div>
  </ModalShell>
);
