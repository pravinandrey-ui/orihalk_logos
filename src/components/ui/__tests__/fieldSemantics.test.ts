import { describe, expect, it } from 'vitest';
import { NO_AUTOFILL_PROPS, secretFieldProps } from '../fieldSemantics';

/**
 * Семантика полей: Chrome не должен предлагать сохранить логин.
 *
 * Ключевое обещание — в секретных полях **нет** `current-password` и
 * `password`: только `new-password` браузеры считают «не логин».
 */

describe('NO_AUTOFILL_PROPS', () => {
  it('отключает автозаполнение и помечает поле как «other»', () => {
    expect(NO_AUTOFILL_PROPS.autoComplete).toBe('off');
    expect(NO_AUTOFILL_PROPS.spellCheck).toBe(false);
    expect(NO_AUTOFILL_PROPS['data-form-type']).toBe('other');
  });
});

describe('secretFieldProps', () => {
  it('использует `new-password`, а не сохранённый пароль', () => {
    const props = secretFieldProps('deepseek');
    // Только `new-password` браузеры считают «не логин»; `current-password`
    // (и `on`) включают предложение сохранить пару.
    expect(props.autoComplete).toBe('new-password');
    expect(props.autoComplete).not.toBe('current-password');
    expect(props.autoComplete).not.toBe('on');
  });

  it('имя привязано к провайдеру: ключи разных сервисов не склеиваются', () => {
    expect(secretFieldProps('deepseek').name).toBe('orichalc-api-key-deepseek');
    expect(secretFieldProps('openrouter').name).toBe('orichalc-api-key-openrouter');
    expect(secretFieldProps('deepseek').name).not.toBe(secretFieldProps('openai').name);
  });

  it('просит не проверять орфографию и помечает форму как «other»', () => {
    const props = secretFieldProps('anthropic');
    expect(props.spellCheck).toBe(false);
    expect(props['data-form-type']).toBe('other');
  });
});
