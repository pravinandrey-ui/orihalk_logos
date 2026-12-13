import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ChatAddressBar, type ChatAddressBarProps } from '../ChatAddressBar';

/**
 * Markup-тест без jsdom (docs/TESTING.md §2): read-only и неактивная кнопка
 * «Перейти» видны прямо в разметке. jsdom в проекте нет.
 */
const URL_KNOWN = 'https://chat.qwen.ai/';

function render(props: Partial<ChatAddressBarProps> = {}): string {
  return renderToStaticMarkup(
    <ChatAddressBar url={URL_KNOWN} onNavigate={() => undefined} {...props} />
  );
}

function inputTag(markup: string): string {
  return markup.match(/<input[^>]*>/)?.[0] ?? '';
}

function goButtonTag(markup: string): string {
  return markup.match(/<button[^>]*data-testid="chat-address-go"[^>]*>/)?.[0] ?? '';
}

// React 19 пишет `readOnly=""`, а классы кнопки содержат `disabled:` — ищем
// именно атрибут, а не подстроку в className.
const isReadonly = (tag: string) => tag.includes('readOnly=""');
const isDisabled = (tag: string) => tag.includes('disabled=""');

describe('ChatAddressBar: read-only и черновик своего адреса', () => {
  it('у известного чата адрес только для чтения, «Перейти» неактивна', () => {
    const markup = render();
    expect(isReadonly(inputTag(markup))).toBe(true);
    expect(inputTag(markup)).toContain(`value="${URL_KNOWN}"`);
    expect(isDisabled(goButtonTag(markup))).toBe(true);
  });

  it('у своего адреса поле редактируется и кнопка активна', () => {
    const markup = render({ isCustom: true });
    expect(isReadonly(inputTag(markup))).toBe(false);
    expect(inputTag(markup)).toContain(`value="${URL_KNOWN}"`);
    expect(isDisabled(goButtonTag(markup))).toBe(false);
  });

  it('«Свой адрес…» включает черновик даже у известного чата', () => {
    const empty = render({ draft: '' });
    expect(isReadonly(inputTag(empty))).toBe(false);
    expect(inputTag(empty)).toContain('value=""');
    expect(isDisabled(goButtonTag(empty))).toBe(true);

    const typed = render({ draft: 'https://example.com/' });
    expect(isReadonly(inputTag(typed))).toBe(false);
    expect(inputTag(typed)).toContain('value="https://example.com/"');
    expect(isDisabled(goButtonTag(typed))).toBe(false);
  });

  it('в черновике показывается ввод, а не URL предыдущего чата', () => {
    const markup = render({ isCustom: true, draft: 'https://draft.example.com/' });
    expect(inputTag(markup)).toContain('value="https://draft.example.com/"');
    expect(inputTag(markup)).not.toContain(`value="${URL_KNOWN}"`);
  });
});
