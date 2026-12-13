import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Markup-контракт Qwen-блока. jsdom в проекте нет (docs/TESTING.md §7), а сам
 * диалог рендерится в Radix-портале, поэтому проверяем его JSX по исходнику:
 * статус «эксперимент» ушёл, а ограничение и технические гейты остались.
 */
const DIALOG = readFileSync(
  fileURLToPath(new URL('../ExternalPromptDialog.tsx', import.meta.url)),
  'utf8'
);
const SETTINGS = readFileSync(
  fileURLToPath(new URL('../../settings/ChatOpenSettingsCard.tsx', import.meta.url)),
  'utf8'
);

/** Участок разметки сразу с двумя Qwen-ветками: предупреждение и блок кнопки. */
function qwenMarkup(): string {
  const start = DIALOG.indexOf('{qwenNeedsInternal && (');
  const end = DIALOG.indexOf('{limitWarning && (', start);
  expect(start, 'начало Qwen-блока не найдено').toBeGreaterThan(-1);
  expect(end, 'конец Qwen-блока не найден').toBeGreaterThan(start);
  return DIALOG.slice(start, end);
}

describe('Qwen-блок ExternalPromptDialog', () => {
  it('не печатает статус «эксперимент»', () => {
    expect(qwenMarkup()).not.toMatch(/эксперимент/i);
  });

  it('печает зрелую подпись и понятное ограничение', () => {
    const markup = qwenMarkup();
    expect(markup).toContain('Ответ через Qwen');
    expect(markup).toContain('работает только в панели приложения');
    expect(markup).toContain('нужен вход в Qwen');
    expect(markup).toContain('data-testid="external-qwen-run"');
  });

  it('сохраняет гейты desktop + internal и обработчик', () => {
    expect(DIALOG).toContain('const qwenSelected = Boolean(desktopChat?.qwen)');
    expect(DIALOG).toContain("const canAutoQwen = qwenSelected && chatOpenMode === 'internal'");
    expect(DIALOG).toContain(
      "const qwenNeedsInternal = qwenSelected && chatOpenMode === 'external'"
    );
    expect(DIALOG).toContain('const handleQwenRun = () => {');
    expect(DIALOG).toContain('onClick={handleQwenRun}');
  });
});

describe('ChatOpenSettingsCard', () => {
  it('описывает ограничение без «Автоматический Qwen»', () => {
    expect(SETTINGS).not.toContain('Автоматический Qwen');
    expect(SETTINGS).toContain('Ответ через Qwen работает только в этом режиме');
    expect(SETTINGS).toContain('нужен вход в Qwen');
  });
});
