import { beforeEach, describe, expect, it } from 'vitest';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { defaultTokenSaving, resolveTokenSaving, TOKEN_SAVING_FLAGS } from '../tokenSaving';

/**
 * Экономия токенов: дефолты наследуются, карта провайдера их заменяет целиком.
 *
 * Ключевое обещание — «значение живёт либо в провайдере, либо в дефолте»:
 * частичной смеси двух источников быть не может.
 */

const DEFAULTS = {
  contextReuse: true,
  promptCaching: false,
  qualityGate: true,
  parallelAnalysis: false,
};

beforeEach(() => {
  useSettingsStore.setState({ ...DEFAULTS, tokenSavingByProvider: {} });
});

describe('defaultTokenSaving', () => {
  it('читает глобальные значения стора', () => {
    expect(defaultTokenSaving()).toEqual(DEFAULTS);
  });
});

describe('resolveTokenSaving', () => {
  it('без своей карты провайдер получает дефолты', () => {
    expect(resolveTokenSaving('local')).toEqual(DEFAULTS);
  });

  it('карта провайдера заменяет дефолты целиком, а не по полям', () => {
    const own = {
      contextReuse: false,
      promptCaching: true,
      qualityGate: false,
      parallelAnalysis: true,
    };
    useSettingsStore.setState({ tokenSavingByProvider: { local: own } });

    expect(resolveTokenSaving('local')).toEqual(own);
    // Соседний провайдер не задет: значения живут раздельно.
    expect(resolveTokenSaving('deepseek')).toEqual(DEFAULTS);
  });

  it('все четыре флага доходят до потребителя', () => {
    useSettingsStore.setState({
      tokenSavingByProvider: {
        deepseek: {
          contextReuse: false,
          promptCaching: false,
          qualityGate: false,
          parallelAnalysis: true,
        },
      },
    });

    const saving = resolveTokenSaving('deepseek');
    expect(TOKEN_SAVING_FLAGS).toHaveLength(4);
    expect(saving.contextReuse).toBe(false);
    expect(saving.promptCaching).toBe(false);
    expect(saving.qualityGate).toBe(false);
    expect(saving.parallelAnalysis).toBe(true);
  });
});
