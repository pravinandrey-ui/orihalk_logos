import React, { useMemo, useState } from 'react';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select';
import { AlertCircle, ClipboardCheck, Sparkles } from 'lucide-react';
import { parseExternalResponse, type ParsedExternalResponse } from '../../utils/externalPrompt';
import { getErrorMessage } from '../../utils/errors';

type SandboxFormat = 'auto' | 'text' | 'json';

/**
 * «Проверка разбора»: вставляете пример ответа внешнего чата и видите, что
 * именно приложение из него извлечёт (прозу/саммари/идеи или JSON).
 *
 * Имя раздела одно — как у под-вкладки. «Песочница» было вторым названием того
 * же места и осталось только в исторических документах. Снимает дублирование
 * логики с диалогом `ExternalPromptDialog`.
 */
export const ParseSandbox: React.FC = () => {
  const [format, setFormat] = useState<SandboxFormat>('auto');
  const [raw, setRaw] = useState('');

  const { parsed, error } = useMemo<{
    parsed: ParsedExternalResponse | null;
    error: string | null;
  }>(() => {
    const value = raw.trim();
    if (!value) return { parsed: null, error: null };
    try {
      return {
        parsed: parseExternalResponse(raw, format === 'auto' ? undefined : format),
        error: null,
      };
    } catch (e) {
      return { parsed: null, error: getErrorMessage(e) || 'Не удалось разобрать ответ' };
    }
  }, [raw, format]);

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      <div className="space-y-3 rounded-2xl border border-zinc-200/80 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-center gap-2">
          <ClipboardCheck className="h-4 w-4 text-primary" />
          <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-200">
            Пример ответа чата
          </span>
        </div>

        <div className="space-y-1.5">
          <Label className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            Формат разбора
          </Label>
          <Select value={format} onValueChange={v => setFormat(v as SandboxFormat)}>
            <SelectTrigger data-testid="parse-sandbox-format" className="h-9 rounded-xl text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="rounded-xl">
              <SelectItem value="auto" className="text-xs">
                Авто (по содержимому)
              </SelectItem>
              <SelectItem value="text" className="text-xs">
                Текст (проза + саммари)
              </SelectItem>
              <SelectItem value="json" className="text-xs">
                JSON (строгий объект)
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        <Textarea
          data-testid="parse-sandbox-input"
          value={raw}
          onChange={e => setRaw(e.target.value)}
          rows={14}
          placeholder={'Вставьте ответ чата…\n\nНапример, JSON:\n{"score": 90, "issues": []}'}
          className="rounded-2xl border-zinc-200 bg-zinc-50/60 font-mono text-2xs leading-relaxed dark:border-zinc-800 dark:bg-zinc-950/50"
        />
      </div>

      <div className="space-y-3 rounded-2xl border border-zinc-200/80 bg-zinc-50/60 p-5 dark:border-zinc-800 dark:bg-zinc-900/40">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-primary" />
          <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-200">
            Что приложение извлечёт
          </span>
        </div>

        {!raw.trim() && (
          <p className="text-2xs leading-snug text-muted-foreground">
            Вставьте ответ слева — здесь появятся проза, саммари и идеи (для текста) или
            разобранный JSON (для строгого формата).
          </p>
        )}

        {error && (
          <div
            data-testid="parse-sandbox-error"
            className="flex items-start gap-2 rounded-2xl border border-danger/30 bg-danger/10 p-3 text-2xs text-danger dark:border-danger/35 dark:bg-danger/15"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>Не удалось разобрать ответ: {error}</span>
          </div>
        )}

        {parsed && parsed.json !== undefined && (
          <pre
            data-testid="parse-sandbox-json"
            className="max-h-80 overflow-auto rounded-2xl border border-zinc-200 bg-white p-3 font-mono text-2xs leading-relaxed text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-300"
          >
            {JSON.stringify(parsed.json, null, 2)}
          </pre>
        )}

        {parsed && parsed.json === undefined && (
          <div className="space-y-3">
            <div className="space-y-1">
              <p className="text-2xs font-semibold text-zinc-600 dark:text-zinc-300">Проза</p>
              <p
                data-testid="parse-sandbox-text"
                className="whitespace-pre-wrap rounded-2xl border border-zinc-200 bg-white p-3 text-2xs leading-relaxed text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-300"
              >
                {parsed.text}
              </p>
            </div>

            {parsed.meta?.summary && (
              <div className="space-y-1">
                <p className="text-2xs font-semibold text-zinc-600 dark:text-zinc-300">Саммари</p>
                <p className="text-2xs leading-relaxed text-muted-foreground dark:text-muted-foreground">
                  {parsed.meta.summary}
                </p>
              </div>
            )}

            {parsed.meta?.ideas && parsed.meta.ideas.length > 0 && (
              <div className="space-y-1">
                <p className="text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
                  Идеи для следующей главы
                </p>
                <ul className="space-y-0.5 text-2xs leading-relaxed text-muted-foreground dark:text-muted-foreground">
                  {parsed.meta.ideas.map((idea, i) => (
                    <li key={i} className="flex gap-2">
                      <span className="text-warning">•</span>
                      <span>{idea}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
