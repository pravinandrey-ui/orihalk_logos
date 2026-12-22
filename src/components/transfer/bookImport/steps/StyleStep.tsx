/**
 * Шаг «Стиль и контроль»: что мы поняли из загруженного текста.
 *
 * Зачем шаг: импорт писал текст, Библию и метаданные, но не создавал ни манеру
 * (`styleConfig`), ни объём и число глав (`generationConfig`), ни набор промптов
 * по жанру. Продолжение такой книги писалось «типичным представителем жанра», а
 * «расстояние до финала» считалось против цели по умолчанию.
 *
 * Всё здесь — данные, а не новый магазин: правки идут в `styleHints` черновика,
 * запись — существующим `buildImportedBook`. Поэтому предпросмотр не может
 * разойтись с результатом: и то и другое считают одни и те же функции
 * (`buildImportedStyleConfig`, `buildImportedGenerationConfig`).
 *
 * Шаг работает и при канале «Без ИИ»: наблюдения детерминированные, модель не
 * нужна. Модельное уточнение — отдельное действие, оно появляется только при
 * наличии ключа и не является обязательным.
 */
import React, { useState } from 'react';
import { Plus, RefreshCw, Sparkles, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { PromptSetSelect } from '@/components/agents-config/PromptSetSelect';
import { PROMPT_SET_LABELS, normalizePromptSetId, type PromptSetId } from '@/agents/prompts/sets/types';
import type { ChapterWordRange } from '../../../../types/book';
import { STYLE_AVOID_MAX, STYLE_RULES_MAX } from '../../../../types/styleFeedback';
import { mergeStyleRule, normalizeStyleRule } from '../../../../utils/styleRules';
import { normalizeChapterWordRange } from '../../../../utils/chapterVolume';
import {
  STYLE_POV_LABELS,
  STYLE_TENSE_LABELS,
  type StyleHints,
} from '../../../../utils/bookImport/styleHints';

interface StyleStepProps {
  hints: StyleHints;
  genre: string;
  hasKey: boolean;
  onChange: (patch: Partial<StyleHints>) => void;
}

/** Заголовок карточки шага: один стиль на все секции. */
const Card: React.FC<{ title: string; hint?: string; children: React.ReactNode }> = ({
  title,
  hint,
  children,
}) => (
  <section className="rounded-2xl border border-zinc-200 bg-white/70 p-3 dark:border-zinc-800 dark:bg-zinc-900/40">
    <div className="mb-2 flex flex-wrap items-baseline justify-between gap-1">
      <h4 className="text-2xs font-semibold text-zinc-700 dark:text-zinc-200">{title}</h4>
      {hint && <span className="text-2xs text-muted-foreground">{hint}</span>}
    </div>
    {children}
  </section>
);

export const StyleStep: React.FC<StyleStepProps> = ({ hints, genre, hasKey, onChange }) => {
  const [ruleDraft, setRuleDraft] = useState('');
  const [avoidDraft, setAvoidDraft] = useState('');

  const addRule = () => {
    const next = mergeStyleRule(hints.styleRules, ruleDraft, STYLE_RULES_MAX);
    if (next.length === hints.styleRules.length) return;
    onChange({ styleRules: next });
    setRuleDraft('');
  };

  const addAvoid = () => {
    const next = mergeStyleRule(hints.styleAvoid, avoidDraft, STYLE_AVOID_MAX);
    if (next.length === hints.styleAvoid.length) return;
    onChange({ styleAvoid: next });
    setAvoidDraft('');
  };

  const cycleSample = () => {
    if (hints.sampleOptions.length === 0) return;
    const next = (hints.sampleIndex + 1) % hints.sampleOptions.length;
    onChange({ sampleIndex: next, userQuote: hints.sampleOptions[next] });
  };

  const setRange = (patch: Partial<ChapterWordRange>) => {
    onChange({ chapterWordRange: normalizeChapterWordRange({ ...hints.chapterWordRange, ...patch }) });
  };

  const detected = hints.pov !== 'unknown';

  return (
    <div className="space-y-3" data-testid="book-import-style">
      <p className="text-2xs leading-relaxed text-muted-foreground">
        Что мы поняли из загруженного текста. Всё правится: при записи книги эти значения уедут
        в манеру продолжения и в объёмные ориентиры глав.
      </p>

      <Card title="Манера" hint={hints.promptSetId ? PROMPT_SET_LABELS[hints.promptSetId] : undefined}>
        {detected ? (
          <p className="text-2xs text-zinc-700 dark:text-zinc-200" data-testid="book-import-style-facts">
            Точка зрения: {STYLE_POV_LABELS[hints.pov]} · время: {STYLE_TENSE_LABELS[hints.tense]} · темп:{' '}
            {hints.tempo}{' '}
            <br />
            диалог: {hints.dialogueShare}% · фраза: {hints.sentenceMedian} сл. · тире и
            многоточия: {hints.dashFrequency}
          </p>
        ) : (
          <p className="text-2xs text-muted-foreground">
            Манера не определена — продолжение пойдёт по жанру.
          </p>
        )}
        <label className="mt-2 flex cursor-pointer items-start gap-2 text-2xs text-zinc-700 dark:text-zinc-200">
          <Checkbox
            checked={hints.useStyle}
            onCheckedChange={value => onChange({ useStyle: value === true })}
            data-testid="book-import-style-use"
            className="mt-0.5"
          />
          <span>Использовать эту манеру при продолжении</span>
        </label>
        {!hasKey && (
          <p className="mt-1 text-2xs text-muted-foreground">
            Ключа API нет: наблюдения посчитаны по тексту, без ИИ.
          </p>
        )}
      </Card>

      <Card
        title="Образцы"
        hint={hints.sampleOptions.length > 0 ? `${hints.sampleOptions.length} кандидатов` : 'нет'}
      >
        {hints.userQuote ? (
          <div className="flex items-start gap-2">
            <p
              className="min-w-0 flex-1 rounded-xl bg-zinc-50 px-2 py-1.5 text-2xs italic leading-relaxed text-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
              data-testid="book-import-style-quote"
            >
              «{hints.userQuote}»
            </p>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label="Другой образец"
              title="Другой образец"
              data-testid="book-import-style-quote-next"
              onClick={cycleSample}
              className="h-7 w-7 shrink-0 rounded-lg p-0 text-muted-foreground"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label="Убрать образец"
              title="Убрать образец"
              data-testid="book-import-style-quote-clear"
              onClick={() => onChange({ userQuote: '' })}
              className="h-7 w-7 shrink-0 rounded-lg p-0 text-muted-foreground hover:text-danger"
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          </div>
        ) : (
          <p className="text-2xs text-muted-foreground">
            Образец не выбран: стилевой блок обойдётся без цитаты.
          </p>
        )}
      </Card>

      <Card title={`Правила книги (${hints.styleRules.length}/${STYLE_RULES_MAX})`}>
        <ul className="space-y-1">
          {hints.styleRules.map((rule, index) => (
            <li key={rule} className="flex items-start gap-1.5 text-2xs text-zinc-700 dark:text-zinc-200">
              <span aria-hidden="true">•</span>
              <span className="min-w-0 flex-1">{rule}</span>
              <button
                type="button"
                aria-label={`Убрать правило ${index + 1}`}
                onClick={() => onChange({ styleRules: hints.styleRules.filter((_r, at) => at !== index) })}
                className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-danger"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-2 flex items-center gap-1.5">
          <Input
            value={ruleDraft}
            data-testid="book-import-style-rule-input"
            placeholder="Добавить правило"
            onChange={event => setRuleDraft(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter') addRule();
            }}
            onBlur={() => setRuleDraft(value => normalizeStyleRule(value))}
            className="h-7 rounded-lg text-2xs"
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={addRule}
            disabled={hints.styleRules.length >= STYLE_RULES_MAX || !ruleDraft.trim()}
            data-testid="book-import-style-rule-add"
            className="h-7 gap-1 rounded-lg px-1.5 text-2xs"
          >
            <Plus className="h-3 w-3" /> Добавить
          </Button>
        </div>
      </Card>

      <Card title={`Избегать (${hints.styleAvoid.length}/${STYLE_AVOID_MAX})`}>
        <ul className="space-y-1">
          {hints.styleAvoid.map((rule, index) => (
            <li key={rule} className="flex items-start gap-1.5 text-2xs text-zinc-700 dark:text-zinc-200">
              <span aria-hidden="true">—</span>
              <span className="min-w-0 flex-1">{rule}</span>
              <button
                type="button"
                aria-label={`Убрать пункт ${index + 1}`}
                onClick={() => onChange({ styleAvoid: hints.styleAvoid.filter((_r, at) => at !== index) })}
                className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-danger"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-2 flex items-center gap-1.5">
          <Input
            value={avoidDraft}
            data-testid="book-import-style-avoid-input"
            placeholder="Чего в книге быть не должно"
            onChange={event => setAvoidDraft(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter') addAvoid();
            }}
            className="h-7 rounded-lg text-2xs"
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={addAvoid}
            disabled={hints.styleAvoid.length >= STYLE_AVOID_MAX || !avoidDraft.trim()}
            data-testid="book-import-style-avoid-add"
            className="h-7 gap-1 rounded-lg px-1.5 text-2xs"
          >
            <Plus className="h-3 w-3" /> Добавить
          </Button>
        </div>
      </Card>

      <Card title="Объём и рамка">
        <div className="flex flex-wrap items-center gap-2 text-2xs text-zinc-700 dark:text-zinc-200">
          <span>Глава:</span>
          <Input
            type="number"
            value={hints.chapterWordRange.min}
            data-testid="book-import-style-words-min"
            onChange={event => setRange({ min: Number(event.target.value) })}
            className="h-7 w-20 rounded-lg text-2xs"
          />
          <span>—</span>
          <Input
            type="number"
            value={hints.chapterWordRange.max}
            data-testid="book-import-style-words-max"
            onChange={event => setRange({ max: Number(event.target.value) })}
            className="h-7 w-20 rounded-lg text-2xs"
          />
          <span className="text-muted-foreground">
            сл. (медиана загруженных глав{' '}
            {hints.chapterWordsMedian.toLocaleString('ru-RU')} сл.)
          </span>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-2xs text-zinc-700 dark:text-zinc-200">
          <span>
            Глав в книге:{' '}
            <span className="font-semibold" data-testid="book-import-style-chapters">
              {hints.targetChapterCount + hints.plannedExtraChapters}
            </span>{' '}
            <span className="text-muted-foreground">(загружено {hints.targetChapterCount})</span>
          </span>
          <label className="flex items-center gap-1.5">
            <span className="text-muted-foreground">планирую продолжение на</span>
            <Input
              type="number"
              min={0}
              value={hints.plannedExtraChapters}
              data-testid="book-import-style-extra-chapters"
              onChange={event =>
                onChange({ plannedExtraChapters: Math.max(0, Number(event.target.value) || 0) })
              }
              className="h-7 w-16 rounded-lg text-2xs"
            />
            <span className="text-muted-foreground">глав</span>
          </label>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-2xs text-zinc-700 dark:text-zinc-200">
          <span className="flex items-center gap-1">
            <Sparkles className="h-3 w-3 text-primary" aria-hidden="true" /> Набор промптов:
          </span>
          <span className="font-semibold">
            {PROMPT_SET_LABELS[normalizePromptSetId(hints.promptSetId)]}
          </span>
          <PromptSetSelect
            value={normalizePromptSetId(hints.promptSetId)}
            onChange={(setId: PromptSetId) => onChange({ promptSetId: setId })}
            ariaLabel="Набор промптов книги"
            testId="book-import-style-prompt-set"
          />
          <span className="text-muted-foreground">
            {genre ? `· жанр «${genre}»` : '· жанр не определён'}
          </span>
        </div>
        {hints.notes.length > 0 && (
          <ul className="mt-2 space-y-0.5 text-2xs text-muted-foreground">
            {hints.notes.map(note => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
};
