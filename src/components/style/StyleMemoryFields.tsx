import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  STYLE_AVOID_MAX,
  STYLE_RULES_MAX,
  STYLE_RULE_MAX,
  STYLE_VARIANCE_HINTS,
  STYLE_VARIANCE_IDS,
  STYLE_VARIANCE_LABELS,
  type StyleVariance,
} from '../../types/styleFeedback';
import {
  mergeStyleRule,
  normalizeStyleRule,
  normalizeStyleRules,
  styleRuleKey,
} from '../../utils/styleRules';
import {
  VOICE_SAMPLE_MAX,
  VOICE_SAMPLE_MIN,
} from '../../utils/voice';

interface StyleMemoryFieldsProps {
  styleRules?: string[];
  styleAvoid?: string[];
  styleVariance?: StyleVariance;
  voiceSample?: string;
  onChange: (patch: {
    styleRules?: string[];
    styleAvoid?: string[];
    styleVariance?: StyleVariance;
    voiceSample?: string;
  }) => void;
}

/** Чипы правил с удалением и полем добавления — один вид на оба списка. */
const RuleList: React.FC<{
  label: string;
  hint: string;
  placeholder: string;
  items: string[];
  max: number;
  onAdd: (text: string) => void;
  onRemove: (text: string) => void;
  testId: string;
}> = ({ label, hint, placeholder, items, max, onAdd, onRemove, testId }) => {
  const [draft, setDraft] = useState('');
  const full = items.length >= max;

  const submit = () => {
    const rule = normalizeStyleRule(draft);
    if (!rule || full) return;
    onAdd(rule);
    setDraft('');
  };

  return (
    <div className="space-y-1.5" data-testid={testId}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
          {label}
        </span>
        <span className="shrink-0 text-2xs tabular-nums text-muted-foreground">
          {items.length}/{max}
        </span>
      </div>
      <p className="text-2xs leading-snug text-muted-foreground">{hint}</p>
      {items.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {items.map(item => (
            <span
              key={styleRuleKey(item)}
              className="inline-flex max-w-full items-center gap-1 rounded-full border border-zinc-200 bg-zinc-50 px-2 py-1 text-2xs text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
            >
              <span className="min-w-0 break-words [overflow-wrap:anywhere]">{item}</span>
              <button
                type="button"
                onClick={() => onRemove(item)}
                aria-label={`Убрать: ${item}`}
                className="shrink-0 rounded-full p-0.5 text-zinc-400 transition-colors hover:bg-zinc-200 hover:text-danger dark:hover:bg-zinc-800"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      ) : null}
      <div className="flex items-center gap-1.5">
        <input
          value={draft}
          maxLength={STYLE_RULE_MAX}
          disabled={full}
          onChange={event => setDraft(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter') {
              event.preventDefault();
              submit();
            }
          }}
          placeholder={full ? 'Достигнут предел' : placeholder}
          className="min-w-0 flex-1 rounded-xl border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-800 outline-none placeholder:text-zinc-400 focus:border-primary/40 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
        />
        <button
          type="button"
          onClick={submit}
          disabled={full || !draft.trim()}
          className="flex h-8 shrink-0 items-center gap-1 rounded-xl border border-zinc-200 px-2.5 text-2xs font-semibold text-primary transition-colors hover:border-primary/40 disabled:opacity-50 dark:border-zinc-700"
        >
          <Plus className="h-3 w-3" /> Добавить
        </button>
      </div>
    </div>
  );
};

/**
 * «Гибкость и память» в модалке стиля: режим манеры, правила книги и «избегать».
 *
 * Гибкость — осознанная смена поведения: `undefined` (старые книги) читается как
 * «Сбалансированно», иначе прежняя формулировка «операторы выполняются буквально»
 * продолжала бы воспроизводить одну манеру из главы в главу. Точка зрения и
 * тональность не варьируются ни в одном режиме.
 *
 * Запись — через `updateBookStyle` владельца модалки: новых ключей хранения нет.
 */
export const StyleMemoryFields: React.FC<StyleMemoryFieldsProps> = ({
  styleRules,
  styleAvoid,
  styleVariance,
  voiceSample,
  onChange,
}) => {
  const rules = normalizeStyleRules(styleRules || [], STYLE_RULES_MAX);
  const avoid = normalizeStyleRules(styleAvoid || [], STYLE_AVOID_MAX);
  const variance = styleVariance ?? 'balanced';
  const voiceLength = (voiceSample ?? '').trim().length;

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <span className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
          Гибкость манеры
        </span>
        <div className="grid gap-1.5 sm:grid-cols-3" role="radiogroup" aria-label="Гибкость манеры">
          {STYLE_VARIANCE_IDS.map(id => {
            const active = variance === id;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onChange({ styleVariance: id })}
                className={cn(
                  'rounded-2xl border p-2.5 text-left transition-colors',
                  active
                    ? 'border-primary/30 bg-zinc-50 dark:border-primary/40 dark:bg-zinc-900/60'
                    : 'border-zinc-200/80 bg-white hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900/30 dark:hover:border-zinc-700'
                )}
              >
                <span
                  className={cn(
                    'block text-xs font-semibold',
                    active ? 'text-primary' : 'text-zinc-700 dark:text-zinc-200'
                  )}
                >
                  {STYLE_VARIANCE_LABELS[id]}
                </span>
                <span className="mt-0.5 block text-2xs leading-snug text-muted-foreground">
                  {STYLE_VARIANCE_HINTS[id]}
                </span>
              </button>
            );
          })}
        </div>
        <p className="text-2xs leading-snug text-muted-foreground">
          Точка зрения и тональность не меняются ни в одном режиме.
        </p>
      </div>

      <div className="space-y-1.5" data-testid="style-voice-sample">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            Образец голоса
          </span>
          <span className="shrink-0 text-2xs tabular-nums text-muted-foreground">
            {voiceLength}/{VOICE_SAMPLE_MAX}
          </span>
        </div>
        <p className="text-2xs leading-snug text-muted-foreground">
          Фрагмент вашего текста, как должна звучать книга. Лучше 300–500 знаков: ритм и
          лексика передаются образцом, а не описанием.
        </p>
        <textarea
          value={voiceSample ?? ''}
          maxLength={VOICE_SAMPLE_MAX}
          onChange={event => onChange({ voiceSample: event.target.value })}
          rows={4}
          aria-label="Образец голоса"
          placeholder="Вставьте 2–4 предложения своей прозы…"
          className="w-full resize-y rounded-xl border border-zinc-200 bg-white px-2.5 py-2 text-xs leading-relaxed text-zinc-800 outline-none placeholder:text-zinc-400 focus:border-primary/40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
        />
        {voiceLength > 0 && voiceLength < VOICE_SAMPLE_MIN && (
          <p className="text-2xs leading-snug text-warning dark:text-warning">
            Коротковато: нужно хотя бы {VOICE_SAMPLE_MIN} знаков, иначе модель угадает ритм.
          </p>
        )}
      </div>

      <RuleList
        testId="style-rules-chips"
        label="Правила стиля книги"
        hint="Операторы манеры, обобщённые из ваших меток. Действуют на всю книгу."
        placeholder="Например: напряжение через действие, а не через называние чувства"
        items={rules}
        max={STYLE_RULES_MAX}
        onAdd={text => onChange({ styleRules: mergeStyleRule(rules, text, STYLE_RULES_MAX) })}
        onRemove={text =>
          onChange({ styleRules: rules.filter(rule => styleRuleKey(rule) !== styleRuleKey(text)) })
        }
      />

      <RuleList
        testId="style-avoid-chips"
        label="Избегать в этой книге"
        hint="Штампы и приёмы, которых быть не должно ни в одной главе."
        placeholder="Например: финал сценой «тьма сгущалась»"
        items={avoid}
        max={STYLE_AVOID_MAX}
        onAdd={text => onChange({ styleAvoid: mergeStyleRule(avoid, text, STYLE_AVOID_MAX) })}
        onRemove={text =>
          onChange({ styleAvoid: avoid.filter(rule => styleRuleKey(rule) !== styleRuleKey(text)) })
        }
      />

      <p className="rounded-2xl bg-zinc-50 p-2.5 text-2xs leading-relaxed text-muted-foreground dark:bg-zinc-900/60">
        Правила и «избегать» попадают в стилевой блок всем, кто пишет и правит текст; память глав
        (зачины и финалы прошлых глав) работает только у писателя.
      </p>
    </div>
  );
};
