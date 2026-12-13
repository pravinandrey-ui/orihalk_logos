// icon-allow-file: две взаимоисключающие ветки одной карточки — пустой бриф и красная зона
import React from 'react';
import { cn } from '@/lib/utils';
import { GOOD, WARNING } from '../icons/semantics';
import {
  BRIEF_COMPONENT_LABELS,
  countRecognizedComponents,
  type CreativeBrief,
} from '../../types/creativeBrief';
import { buildBriefDoctor } from '../../utils/briefDoctor';
import { CopyButton } from '../ui/copy-button';

interface BriefHealthCardProps {
  brief: CreativeBrief | null;
  className?: string;
  /** Открыть детерминированный «допрос» по красной зоне. */
  onGrill?: () => void;
}

/**
 * «Здоровье брифа»: красная зона входа, а не оценка замысла.
 *
 * Четыре поля — механизм, правила, цена, игра — отвечают на вопрос, из-за
 * которого архитектор заполнял пустоту клише. Карточка не блокирует создание:
 * она показывает, какие пустоты автор оставляет модели.
 */
export const BriefHealthCard: React.FC<BriefHealthCardProps> = ({
  brief,
  className,
  onGrill,
}) => {
  const doctor = buildBriefDoctor(brief);
  const recognized = countRecognizedComponents(brief);
  const total = BRIEF_COMPONENT_LABELS.length;
  const labels = doctor.gaps.map(gap => gap.label);

  if (!brief) {
    return (
      <div
        data-testid="brief-health"
        className={cn(
          'flex items-start gap-2 rounded-2xl border border-zinc-200 bg-zinc-50 p-3 text-2xs leading-relaxed text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-300',
          className
        )}
      >
        <WARNING className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
        <span>
          Замысел не разобран. Если оставить вход пустым, архитектор заполнит механизм, цену и
          игру жанровыми клише. Допишите бриф или проработайте его заново.
        </span>
      </div>
    );
  }

  if (doctor.gaps.length > 0) {
    return (
      <div
        data-testid="brief-health"
        className={cn(
          'space-y-2 rounded-2xl border border-warning/25 bg-warning/10 p-3 text-2xs leading-relaxed text-warning dark:border-warning/30 dark:bg-warning/15 dark:text-warning',
          className
        )}
      >
        <div className="flex items-center gap-1.5 text-2xs font-bold uppercase tracking-wider">
          <WARNING className="h-3.5 w-3.5" /> Здоровье брифа · красная зона
        </div>
        <p>
          Не хватает: <strong>{labels.join(', ')}</strong>. Это 20 % полей, которые убирают
          большую часть клише архитектора: без них он придумает правило, цену и игру сам.
        </p>
        {doctor.questions.length > 0 && (
          <div className="space-y-1">
            <div className="font-semibold">Спросите себя:</div>
            <ol className="list-decimal space-y-0.5 pl-4 opacity-90">
              {doctor.questions.slice(0, 3).map((question, index) => (
                <li key={index}>{question}</li>
              ))}
            </ol>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="opacity-80">
            {recognized >= total
              ? 'Все разделы распознаны, но красная зона неполная.'
              : `Распознано разделов: ${recognized}.`}{' '}
            Создание не блокируется.
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {onGrill && (
              <button
                type="button"
                onClick={onGrill}
                data-testid="brief-doctor-open"
                className="rounded-lg border border-warning/30 px-2 py-1 text-2xs font-semibold text-warning hover:bg-warning/10 dark:border-warning/40 dark:text-warning"
              >
                Допросить
              </button>
            )}
            {doctor.questions.length > 0 && (
              <CopyButton
                text={doctor.questions
                  .map((question, index) => `${index + 1}. ${question}`)
                  .join('\n')}
                label="Скопировать вопросы"
                testId="brief-doctor-copy"
                className="h-7 rounded-lg text-2xs"
              />
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="brief-health"
      className={cn(
        'flex items-start gap-2 rounded-2xl border border-success/25 bg-success/10 p-3 text-2xs leading-relaxed text-success dark:border-success/30 dark:bg-success/15 dark:text-success',
        className
      )}
    >
      <GOOD className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span>Красная зона заполнена: механизм, правила, цена и игра есть.</span>
    </div>
  );
};
