import React from 'react';
import { CollapsibleSection } from '../ui/collapsible-section';
import { CopyButton } from '../ui/copy-button';

export interface ChatPromptBlockProps {
  /** Готовый текст промпта: копируется как есть и показывается в теле. */
  prompt: string;
  /** Название блока: «Промпт для чата». */
  label?: string;
  /** Оценка объёма — подпись «≈ N токенов». */
  tokens?: number | null;
  /** Действия шапки: «Открыть чат», выбор чата. */
  actions?: React.ReactNode;
  /** `data-testid` обёртки (клик по шапке раскрывает тело). */
  testId?: string;
  /** `data-testid` блока `<pre>` с текстом. */
  promptTestId?: string;
  /** `data-testid` кнопки копирования. */
  copyTestId?: string;
  /** По умолчанию промпт свёрнут: это транспорт, а не контент. */
  defaultOpen?: boolean;
}

/**
 * Промпт — транспорт, а не контент.
 *
 * Один вид во всех диалогах: название, цена в токенах, акцентная кнопка
 * «Скопировать промпт» и свёрнутое тело. Копирование доступно без раскрытия —
 * ради этого блока диалог и открывается. Сворачивание держит общий
 * `CollapsibleSection`, второго механизма `<details>` в проекте нет.
 */
export const ChatPromptBlock: React.FC<ChatPromptBlockProps> = ({
  prompt,
  label = 'Промпт для чата',
  tokens,
  actions,
  testId,
  promptTestId,
  copyTestId,
  defaultOpen = false,
}) => (
  // `min-w-0` без `overflow-hidden`: шапка и так переносится по `flex-wrap`, а
  // обрезка контейнера срезала фокусный ring у кнопок шапки (они стоят вплотную
  // к её краю). Отступы шапки и тела симметричны (`py-1` у обоих) — раньше
  // зазор `space-y-2` был только между ними, и сверху карточка выглядела
  // свободнее, чем снизу.
  <div data-testid={testId} className="min-w-0">
    <CollapsibleSection
      defaultOpen={defaultOpen}
      appearance="plain"
      className="space-y-1"
      headerClassName="py-1"
      contentClassName="py-1"
      header={
        <span className="flex min-w-0 items-center gap-1.5 text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
          <span className="whitespace-nowrap">{label}</span>
          {typeof tokens === 'number' && (
            <span className="shrink-0 font-mono font-normal text-muted-foreground">
              · ≈ {tokens} токенов
            </span>
          )}
        </span>
      }
      actions={
        <>
          {actions}
          <CopyButton text={prompt} testId={copyTestId} label="Скопировать промпт" />
        </>
      }
    >
      <pre
        data-testid={promptTestId}
        className="max-h-56 overflow-auto whitespace-pre-wrap rounded-2xl border border-zinc-200 bg-zinc-50 p-3 font-mono text-2xs leading-relaxed text-zinc-700 select-text dark:border-zinc-800 dark:bg-zinc-950/50 dark:text-zinc-300"
      >
        {prompt}
      </pre>
    </CollapsibleSection>
  </div>
);
