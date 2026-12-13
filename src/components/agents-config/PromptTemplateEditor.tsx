import React, { useEffect, useRef, useState } from 'react';
import { Button } from '../ui/button';
import { Label } from '../ui/label';
import { PromptToken } from '../ui/prompt-token';
import { Textarea } from '../ui/textarea';
import type { DiffToken } from '../../utils/textDiff';
import { diffLinesAsync } from '../../utils/textDiffWorker';
import { reportError } from '../../utils/errorReporter';
import { PROMPT_VARIABLES } from '../../utils/promptVariables';
import { cn } from '@/lib/utils';
import { AlertCircle, AlertTriangle, RotateCcw, Save, Split } from 'lucide-react';

export interface PromptPlaceholder {
  token: string;
  label: string;
  description: string;
}

export interface PromptPreset {
  id: string;
  name: string;
  description: string;
  template: string;
}

interface PromptTemplateEditorProps {
  /** Черновик шаблона (ещё не сохранённый). */
  value: string;
  onChange: (value: string) => void;
  placeholders: readonly PromptPlaceholder[];
  validation: { ok: boolean; error?: string };
  unknownPlaceholders: string[];
  /** Черновик отличается от сохранённого значения выбранной цели. */
  isDirty: boolean;
  onSave: () => void;
  onResetToDefault: () => void;
  /** Для чата и агента — «Сбросить к глобальному». */
  onResetToGlobal?: () => void;
  /** Дефолтный шаблон — база для диффа «Отличия от default». */
  defaultTemplate: string;
  presets?: readonly PromptPreset[];
  /** Показать ряд «книжных» плейсхолдеров (объём главы, число глав). */
  volumePlaceholders?: boolean;
  label?: string;
  placeholderLabel?: string;
  textareaTestId?: string;
  warningTestId?: string;
  diffTestId?: string;
  children?: React.ReactNode;
}

/**
 * Переиспользуемый редактор шаблона промпта: textarea (mono), кнопки
 * плейсхолдеров, валидация, предупреждение о незнакомых токенах, чипы пресетов,
 * строчный дифф с default и кнопки сохранения/сброса. Общий для обёртки этапа,
 * промпта идей и промпта стиля.
 */
export const PromptTemplateEditor: React.FC<PromptTemplateEditorProps> = ({
  value,
  onChange,
  placeholders,
  validation,
  unknownPlaceholders,
  isDirty,
  onSave,
  onResetToDefault,
  onResetToGlobal,
  defaultTemplate,
  presets,
  volumePlaceholders = false,
  label = 'Шаблон',
  placeholderLabel = 'Доступные плейсхолдеры',
  textareaTestId,
  warningTestId = 'unknown-placeholders-warning',
  diffTestId = 'prompt-template-diff',
  children,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [showDiff, setShowDiff] = useState(false);
  const [diff, setDiff] = useState<DiffToken[]>([]);
  const [isDiffLoading, setIsDiffLoading] = useState(false);

  // Построчный diff считается в воркере; повторное переключение отменяет
  // прошлый расчёт, чтобы старый результат не «догнал» новый шаблон.
  useEffect(() => {
    if (!showDiff) {
      setDiff([]);
      setIsDiffLoading(false);
      return;
    }
    const controller = new AbortController();
    setIsDiffLoading(true);
    diffLinesAsync(defaultTemplate, value, { signal: controller.signal })
      .then(tokens => {
        setDiff(tokens);
        setIsDiffLoading(false);
      })
      .catch(error => {
        if (controller.signal.aborted) return;
        setIsDiffLoading(false);
        // Сбой расчёта не прячем: иначе «изменений нет» соврёт про шаблон.
        reportError(error, 'prompts.template-diff', { silent: true });
      });
    return () => controller.abort();
  }, [showDiff, defaultTemplate, value]);

  const insertPlaceholder = (token: string) => {
    const el = textareaRef.current;
    if (!el) {
      onChange(`${value}${token}`);
      return;
    }
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    onChange(`${value.slice(0, start)}${token}${value.slice(end)}`);
    // Возвращаем курсор после вставленного токена.
    window.requestAnimationFrame(() => {
      el.focus();
      const pos = start + token.length;
      el.setSelectionRange(pos, pos);
    });
  };

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">{label}</Label>
        <Textarea
          ref={textareaRef}
          data-testid={textareaTestId}
          value={value}
          onChange={e => onChange(e.target.value)}
          rows={12}
          className="rounded-2xl border-zinc-200 bg-zinc-50/60 font-mono text-xs leading-relaxed dark:border-zinc-800 dark:bg-zinc-950/50"
        />
        {!validation.ok && (
          <p className="flex items-center gap-1.5 text-2xs text-danger">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            {validation.error}
          </p>
        )}
        {unknownPlaceholders.length > 0 && (
          <p
            data-testid={warningTestId}
            className="flex items-start gap-1.5 text-2xs leading-snug text-warning dark:text-warning"
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              Незнакомые плейсхолдеры: {unknownPlaceholders.join(', ')}. Они попадут в промпт как
              есть — доступны только{' '}
              {placeholders.map(ph => ph.token).join(', ')}.
            </span>
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
          {placeholderLabel}
        </Label>
        <div className="flex flex-wrap gap-1.5">
          {placeholders.map(ph => (
            <PromptToken
              key={ph.token}
              token={ph.token}
              title={`${ph.label} — ${ph.description}`}
              onClick={() => insertPlaceholder(ph.token)}
            />
          ))}
        </div>
      </div>

      {/* Книжные величины: цифры объёма берутся из настроек книги, а не из шаблона. */}
      {volumePlaceholders && (
        <div className="space-y-1.5" data-testid="prompt-volume-placeholders">
          <Label className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            Объём и число глав (из настроек книги)
          </Label>
          {/* Тот же `PromptToken`, что и у системных плейсхолдеров: это один объект. */}
          <div className="flex flex-wrap gap-1.5">
            {PROMPT_VARIABLES.map(variable => (
              <PromptToken
                key={variable.token}
                token={variable.token}
                title={`${variable.label} — ${variable.description}`}
                onClick={() => insertPlaceholder(variable.token)}
              />
            ))}
          </div>
          <p className="text-2xs leading-snug text-muted-foreground">
            Объём главы берётся из книги («Стиль и объём») — шаблон не хранит собственных цифр.
          </p>
        </div>
      )}

      {presets && presets.length > 0 && (
        <div className="space-y-1.5">
          <Label className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            Пресеты
          </Label>
          <div className="flex flex-wrap gap-1.5">
            {presets.map(preset => (
              <Button
                key={preset.id}
                type="button"
                variant="outline"
                size="xs"
                title={preset.description}
                onClick={() => onChange(preset.template)}
                className="rounded-lg text-2xs font-medium"
              >
                {preset.name}
              </Button>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setShowDiff(v => !v)}
          aria-pressed={showDiff}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-2xs font-medium transition-colors',
            showDiff
              ? 'bg-primary/10 text-primary dark:bg-primary/15 dark:text-primary'
              : 'text-muted-foreground hover:text-zinc-800 dark:hover:text-zinc-200'
          )}
        >
          <Split className="h-3.5 w-3.5" />
          Отличия от default
        </button>

        {showDiff && isDiffLoading && (
          <div
            data-testid="prompt-diff-loading"
            className="rounded-2xl border border-zinc-200 bg-white p-3 text-2xs text-muted-foreground dark:border-zinc-800 dark:bg-zinc-950/60"
          >
            Считаю различия…
          </div>
        )}

        {showDiff && !isDiffLoading && (
          <pre
            data-testid={diffTestId}
            className="max-h-64 overflow-auto whitespace-pre-wrap rounded-2xl border border-zinc-200 bg-white p-3 font-mono text-2xs leading-relaxed dark:border-zinc-800 dark:bg-zinc-950/60"
          >
            {diff.map((token, index) =>
              token.type === 'equal' ? (
                <span key={index} className="text-muted-foreground dark:text-muted-foreground">
                  {token.text}
                </span>
              ) : (
                <span
                  key={index}
                  className={cn(
                    'rounded',
                    token.type === 'add'
                      ? 'bg-success/10 text-success dark:bg-success/15 dark:text-success'
                      : 'bg-danger/10 text-danger line-through dark:bg-danger/15 dark:text-danger'
                  )}
                >
                  {token.text}
                </span>
              )
            )}
          </pre>
        )}
      </div>

      {children}

      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={onSave} disabled={!validation.ok} className="gap-1.5 rounded-xl text-xs">
          <Save className="h-3.5 w-3.5" /> Сохранить
        </Button>
        {isDirty && validation.ok && (
          <span className="text-2xs font-medium text-warning dark:text-warning">
            Не сохранено
          </span>
        )}
        {onResetToGlobal && (
          <Button variant="outline" onClick={onResetToGlobal} className="gap-1.5 rounded-xl text-xs">
            <RotateCcw className="h-3.5 w-3.5" /> Сбросить к глобальному
          </Button>
        )}
        <Button
          variant="ghost"
          onClick={onResetToDefault}
          className="gap-1.5 rounded-xl text-xs text-muted-foreground hover:text-zinc-900 dark:hover:text-zinc-100"
        >
          <RotateCcw className="h-3.5 w-3.5" /> Сбросить к default
        </Button>
      </div>
    </div>
  );
};
