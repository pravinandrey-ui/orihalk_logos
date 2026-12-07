import React from 'react';
import { AlertCircle } from 'lucide-react';
import { previewText } from './externalDialogText';
import type {
  ExternalResponseFormat,
  ParsedExternalResponse,
} from '../../utils/externalPrompt';

export interface ExternalResponsePreviewProps {
  /** Разобранный ответ; `null` — разбор не удался или ответ пуст. */
  parsed: ParsedExternalResponse | null;
  /** Текст ошибки разбора: важнее предпросмотра, показываем именно его. */
  parseError: string | null;
  /** Ожидаемый формат — попадает в сообщение об ошибке. */
  responseFormat: ExternalResponseFormat;
  /** Метаданные (саммари и идеи) читает только мастер прозы. */
  agentId: string;
}

/**
 * Предпросмотр разобранного ответа внешнего чата: JSON как есть, иначе текст
 * с метаданными мастера прозы. Вынесен из диалога — там осталась воронка шагов.
 */
export const ExternalResponsePreview: React.FC<ExternalResponsePreviewProps> = ({
  parsed,
  parseError,
  responseFormat,
  agentId,
}) => (
  <section
    data-testid="external-response-preview"
    className="space-y-2 border-t border-zinc-100 pt-4 dark:border-zinc-800"
  >
    <p className="text-2xs font-semibold text-zinc-600 dark:text-zinc-300">Предпросмотр</p>

    {parseError ? (
      <div className="flex items-start gap-2 rounded-2xl border border-danger/30 bg-danger/10 p-3 text-2xs text-danger dark:border-danger/35 dark:bg-danger/15">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>
          Не удалось разобрать ответ ({responseFormat.toUpperCase()}): {parseError}
        </span>
      </div>
    ) : parsed && parsed.json !== undefined ? (
      <pre className="max-h-56 overflow-auto rounded-2xl border border-zinc-200 bg-zinc-50 p-3 font-mono text-2xs leading-relaxed text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950/50 dark:text-zinc-300">
        {JSON.stringify(parsed.json, null, 2)}
      </pre>
    ) : (
      <div className="space-y-2">
        <p className="whitespace-pre-wrap rounded-2xl border border-zinc-200 bg-zinc-50 p-3 text-2xs leading-relaxed text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950/50 dark:text-zinc-300">
          {parsed?.text ? previewText(parsed.text) : ''}
        </p>

        {agentId === 'writer' && parsed?.meta && (
          <div className="space-y-2 rounded-2xl border border-zinc-200 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-zinc-900/50">
            {parsed.meta.summary && (
              <div>
                <p className="text-2xs font-semibold text-zinc-600 dark:text-zinc-300">Саммари</p>
                <p className="text-2xs leading-relaxed text-muted-foreground dark:text-muted-foreground">
                  {parsed.meta.summary}
                </p>
              </div>
            )}
            {parsed.meta.ideas && parsed.meta.ideas.length > 0 && (
              <div>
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
    )}
  </section>
);
