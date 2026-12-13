import React from 'react';
import { Ban, Plus, Quote, Trash2, X } from 'lucide-react';
import { getStyleOperators } from '../../data/styleInstruction';
import { QuoteSource, Tempo } from '../../data/schemas';
import type { AuthorStyleProfile, ProfileGenres, StyleOperators } from '../../data/schemas';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';
import { Button } from '../ui/button';
import { DetailField, DetailFields } from '../ui/detailFields';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import { cn } from '@/lib/utils';

/** Операторы v5, редактируемые в формах Библиотеки и просматриваемые в карточках. */
export type StyleOperatorsValue = StyleOperators;

const TEMPO_OPTIONS: Tempo[] = ['быстрый', 'средний', 'медленный', 'переменный'];

/** Подписи источника образца: определяют, можно ли воспроизводить текст дословно. */
const QUOTE_BADGES: Record<
  QuoteSource | 'user',
  { emoji: string; label: string; hint: string; className: string }
> = {
  'public-domain': {
    emoji: '🟢',
    label: 'Общественное достояние',
    hint: 'Фрагмент из произведения, перешедшего в общественное достояние.',
    className: 'border-success/25 bg-success/10 text-success dark:border-success/30 dark:bg-success/15 dark:text-success',
  },
  paraphrase: {
    emoji: '🔵',
    label: 'Пример фраз',
    hint: 'Пример фраз — пересказ чужой манеры своими словами: текст автора не воспроизводится (произведение защищено авторским правом).',
    className: 'border-info/25 bg-info/10 text-info dark:border-info/30 dark:bg-info/15 dark:text-info',
  },
  'user-provided': {
    emoji: '🟡',
    label: 'Ваш текст',
    hint: 'Ваш образец. Ответственность за права на текст — на вас.',
    className: 'border-warning/25 bg-warning/10 text-warning dark:border-warning/30 dark:bg-warning/15 dark:text-warning',
  },
  user: {
    emoji: '🟡',
    label: 'Ваш текст',
    hint: 'Ваш образец. Ответственность за права на текст — на вас.',
    className: 'border-warning/25 bg-warning/10 text-warning dark:border-warning/30 dark:bg-warning/15 dark:text-warning',
  },
};

export const QuoteBadge: React.FC<{ source: QuoteSource | 'user' }> = ({ source }) => {
  const badge = QUOTE_BADGES[source];
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className={cn(
            'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-2xs font-semibold',
            badge.className
          )}
        >
          <span aria-hidden>{badge.emoji}</span>
          {badge.label}
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs text-xs">{badge.hint}</TooltipContent>
    </Tooltip>
  );
};

/**
 * Операторы v5 — только чтение, строками «метка → значение».
 *
 * Табличного шелла (рамка `rounded-xl border` плюс зебра `bg-zinc-50/70`) больше
 * нет: панель описания — не операторная таблица, а паспорт записи. Рамка и зебра
 * ставили рядом два языка в одной области — чипы жанров и таблицу; разделяет
 * теперь только вертикальный ритм `DetailFields`.
 *
 * `StyleOperatorFields` — тот же список **без** `dl`: панель стиля собирает один
 * `dl` (жанры сверху → операторы → факты), иначе подряд шли бы два списка.
 */
export const StyleOperatorFields: React.FC<{ profile: AuthorStyleProfile }> = ({ profile }) => {
  const operators = getStyleOperators(profile);
  return (
    <>
      {operators.map(op => (
        <DetailField key={op.label} label={op.label}>
          {op.value}
        </DetailField>
      ))}
    </>
  );
};

/** Публичное имя операторов: `DetailFields` вокруг того же списка строк. */
export const StyleOperatorTable: React.FC<{
  profile: AuthorStyleProfile;
  /** Плотный список: карточка идеи мастера, предпросмотр операторов. */
  compact?: boolean;
  className?: string;
}> = ({ profile, compact, className }) => (
  <DetailFields compact={compact} className={className}>
    <StyleOperatorFields profile={profile} />
  </DetailFields>
);

/** Жанровые чипы профиля: основной / рынок / приёмы. */
export const GenreGroups: React.FC<{
  profile: AuthorStyleProfile;
  compact?: boolean;
  className?: string;
}> = ({ profile, compact, className }) => {
  const groups = [
    {
      key: 'primary',
      label: 'Основной',
      items: [profile.genres.primary],
      cls: 'bg-primary/10 text-primary dark:bg-primary/15 dark:text-primary',
    },
    {
      key: 'market',
      // Подпись зависит от количества: «Дополнительный» / «Дополнительные».
      label: profile.genres.market.length > 1 ? 'Дополнительные' : 'Дополнительный',
      items: profile.genres.market,
      cls: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-muted-foreground',
    },
    {
      key: 'techniques',
      label: 'Приёмы',
      items: profile.genres.techniques,
      cls: 'bg-success/10 text-success dark:bg-success/15 dark:text-success',
    },
  ];

  return (
    <div className={cn('space-y-1.5', className)}>
      {groups.map(group => {
        const items = compact ? group.items.slice(0, 3) : group.items;
        if (items.length === 0) return null;
        return (
          <div key={group.key} className="flex flex-wrap items-center gap-1">
            <span className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
              {group.label}
            </span>
            {items.map(item => (
              <span key={item} className={cn('rounded-lg px-1.5 py-0.5 text-2xs', group.cls)}>
                {item}
              </span>
            ))}
          </div>
        );
      })}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Редакторы                                                           */
/* ------------------------------------------------------------------ */

const Field: React.FC<{ label: string; hint?: string; children: React.ReactNode }> = ({
  label,
  hint,
  children,
}) => (
  <div className="space-y-1">
    <Label className="text-2xs font-semibold text-zinc-600 dark:text-zinc-300">{label}</Label>
    {children}
    {hint && <p className="text-2xs leading-snug text-muted-foreground">{hint}</p>}
  </div>
);

/** Редактор жанровой разбивки автора/пресета: primary + market + techniques. */
export const GenreGroupsEditor: React.FC<{
  value: ProfileGenres;
  onChange: (next: ProfileGenres) => void;
}> = ({ value, onChange }) => {
  const [marketDraft, setMarketDraft] = React.useState('');
  const [techniqueDraft, setTechniqueDraft] = React.useState('');

  const addTo = (key: 'market' | 'techniques', raw: string) => {
    const item = raw.trim();
    if (!item || value[key].includes(item)) return;
    onChange({ ...value, [key]: [...value[key], item] });
  };

  return (
    <div className="space-y-3">
      <Field label="Основной жанр">
        <Input
          value={value.primary}
          onChange={e => onChange({ ...value, primary: e.target.value })}
          placeholder="Например: Городское фэнтези"
          className="h-8 rounded-lg text-xs"
        />
      </Field>

      {(['market', 'techniques'] as const).map(key => (
        <div key={key} className="space-y-1.5">
          <Label className="text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
            {key === 'market' ? 'Дополнительные жанры' : 'Приёмы'}
          </Label>
          <div className="flex flex-wrap gap-1">
            {value[key].map(item => (
              <span
                key={item}
                className="inline-flex items-center gap-1 rounded-lg bg-zinc-100 px-2 py-0.5 text-2xs text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
              >
                {item}
                <button
                  type="button"
                  aria-label={`Убрать ${item}`}
                  onClick={() => onChange({ ...value, [key]: value[key].filter(x => x !== item) })}
                  className="text-muted-foreground hover:text-danger"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </span>
            ))}
          </div>
          <div className="flex gap-1.5">
            <Input
              value={key === 'market' ? marketDraft : techniqueDraft}
              onChange={e =>
                key === 'market' ? setMarketDraft(e.target.value) : setTechniqueDraft(e.target.value)
              }
              onKeyDown={e => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                addTo(key, key === 'market' ? marketDraft : techniqueDraft);
                if (key === 'market') setMarketDraft(''); else setTechniqueDraft('');
              }}
              placeholder={key === 'market' ? 'Дополнительный жанр + Enter' : 'Приём + Enter'}
              className="h-7 rounded-lg text-2xs"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 shrink-0 gap-1 rounded-lg text-2xs"
              onClick={() => {
                addTo(key, key === 'market' ? marketDraft : techniqueDraft);
                if (key === 'market') setMarketDraft(''); else setTechniqueDraft('');
              }}
            >
              <Plus className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
};

/**
 * Редактор операторов v5: шесть текстовых/выборочных полей, образец с источником
 * и список antiPatterns (3–5 пунктов).
 */
export const StyleOperatorsEditor: React.FC<{
  value: StyleOperatorsValue;
  onChange: (next: StyleOperatorsValue) => void;
}> = ({ value, onChange }) => {
  const set = (patch: Partial<StyleOperatorsValue>) => onChange({ ...value, ...patch });

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Синтаксис">
          <Textarea
            rows={2}
            value={value.syntax}
            onChange={e => set({ syntax: e.target.value })}
            className="rounded-lg text-2xs leading-relaxed"
          />
        </Field>
        <Field label="Лексика">
          <Textarea
            rows={2}
            value={value.lexicon}
            onChange={e => set({ lexicon: e.target.value })}
            className="rounded-lg text-2xs leading-relaxed"
          />
        </Field>
        <Field label="Метафорика">
          <Textarea
            rows={2}
            value={value.metaphor}
            onChange={e => set({ metaphor: e.target.value })}
            className="rounded-lg text-2xs leading-relaxed"
          />
        </Field>
        <Field label="Точка зрения (POV)">
          <Textarea
            rows={2}
            value={value.pov}
            onChange={e => set({ pov: e.target.value })}
            className="rounded-lg text-2xs leading-relaxed"
          />
        </Field>
        <Field label="Тональность (тон)">
          <Textarea
            rows={2}
            value={value.tonality}
            onChange={e => set({ tonality: e.target.value })}
            className="rounded-lg text-2xs leading-relaxed"
          />
        </Field>
        <Field label="Темп">
          <Select value={value.tempo} onValueChange={v => set({ tempo: v as Tempo })}>
            <SelectTrigger className="h-8 rounded-lg text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="rounded-xl">
              {TEMPO_OPTIONS.map(tempo => (
                <SelectItem key={tempo} value={tempo}>
                  {tempo}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>

      <div className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50/60 p-3 dark:border-zinc-800 dark:bg-zinc-900/40">
        <div className="flex items-center justify-between gap-2">
          <Label className="flex items-center gap-1 text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
            <Quote className="h-3.5 w-3.5" /> Образец стиля
          </Label>
          <Select
            value={value.quoteSource ?? 'paraphrase'}
            onValueChange={v => set({ quoteSource: v as QuoteSource })}
          >
            <SelectTrigger className="h-7 w-[210px] rounded-lg text-2xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="rounded-xl">
              <SelectItem value="paraphrase">Пример фраз</SelectItem>
              <SelectItem value="public-domain">Общественное достояние</SelectItem>
              <SelectItem value="user-provided">Ваш текст</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Textarea
          rows={3}
          maxLength={500}
          value={value.sampleQuote ?? ''}
          onChange={e => set({ sampleQuote: e.target.value || undefined })}
          placeholder="Пример фраз (пересказ) или фрагмент в общественном достоянии (до 500 символов)"
          className="rounded-lg font-serif text-2xs leading-relaxed"
        />
        <p className="text-2xs text-muted-foreground">
          Не вставляйте чужие защищённые авторским правом отрывки — используйте пример фраз или
          общественное достояние.
        </p>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label className="flex items-center gap-1 text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
            <Ban className="h-3.5 w-3.5" /> Избегать (1–5 пунктов)
          </Label>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={value.antiPatterns.length >= 5}
            onClick={() => set({ antiPatterns: [...value.antiPatterns, ''] })}
            className="h-7 gap-1 rounded-lg text-2xs"
          >
            <Plus className="h-3.5 w-3.5" /> Добавить
          </Button>
        </div>
        {value.antiPatterns.map((item, index) => (
          <div key={index} className="flex gap-1.5">
            <Input
              value={item}
              onChange={e => {
                const next = [...value.antiPatterns];
                next[index] = e.target.value;
                set({ antiPatterns: next });
              }}
              className="h-8 rounded-lg text-2xs"
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Удалить пункт"
              disabled={value.antiPatterns.length <= 1}
              onClick={() =>
                set({ antiPatterns: value.antiPatterns.filter((_, i) => i !== index) })
              }
              className="h-8 w-8 shrink-0 rounded-lg text-muted-foreground hover:text-danger"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
};

