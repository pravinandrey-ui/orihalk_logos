import type { PromptSystemSource } from '../../utils/promptAudit';

/** Предпросмотр ответа: первые 300 символов + многоточие. */
export function previewText(text: string): string {
  const trimmed = text.trim();
  return trimmed.length > 300 ? `${trimmed.slice(0, 300)}…` : trimmed;
}

/** Подпись источника системного промпта для бейджа секции. */
export const SOURCE_LABELS: Record<PromptSystemSource, string> = {
  override: 'override книги',
  'agent-default': 'дефолт агента',
  'custom-agent': 'свой агент',
};
