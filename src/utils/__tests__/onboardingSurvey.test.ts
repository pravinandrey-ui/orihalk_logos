import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ONBOARDING_SURVEY_VERSION,
  readOnboardingSurvey,
  saveOnboardingSurvey,
} from '../onboardingSurvey';
import { stubWebStorage } from '../../test/helpers/storage';

const SURVEY_KEY = 'orichalc.onboardingSurvey';

function writeRaw(value: unknown): void {
  localStorage.setItem(SURVEY_KEY, typeof value === 'string' ? value : JSON.stringify(value));
}

describe('стартовый опрос', () => {
  beforeEach(() => {
    stubWebStorage();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('до ответа не завершён', () => {
    expect(readOnboardingSurvey()).toEqual({
      version: ONBOARDING_SURVEY_VERSION,
      done: false,
    });
  });

  it('старый done без версии считается незавершённым', () => {
    writeRaw({ done: true, mode: 'self', form: 'novel' });
    expect(readOnboardingSurvey()).toEqual({
      version: ONBOARDING_SURVEY_VERSION,
      done: false,
    });
  });

  it('запись другой версии не завершает новый опрос', () => {
    writeRaw({ version: 1, done: true });
    expect(readOnboardingSurvey()).toEqual({
      version: ONBOARDING_SURVEY_VERSION,
      done: false,
    });
  });

  it('сохраняет все выбранные поля один раз', () => {
    saveOnboardingSurvey({
      mode: 'self',
      form: 'novella',
      complexity: 'extended',
      theme: 'paper',
      fontFamily: 'georgia',
      fontSize: 18,
      lineHeight: 2,
    });
    expect(readOnboardingSurvey()).toEqual({
      version: ONBOARDING_SURVEY_VERSION,
      done: true,
      mode: 'self',
      form: 'novella',
      complexity: 'extended',
      theme: 'paper',
      fontFamily: 'georgia',
      fontSize: 18,
      lineHeight: 2,
    });
  });

  it('пропуск запоминается без предпочтений', () => {
    saveOnboardingSurvey({});
    expect(readOnboardingSurvey()).toEqual({
      version: ONBOARDING_SURVEY_VERSION,
      done: true,
    });
  });

  it('невалидные значения игнорируются', () => {
    writeRaw({
      version: ONBOARDING_SURVEY_VERSION,
      done: true,
      mode: 'unknown',
      form: 'epic',
      complexity: 'super',
      theme: 'neon',
      fontFamily: 'comic',
      fontSize: 999,
      lineHeight: 0,
    });
    expect(readOnboardingSurvey()).toEqual({
      version: ONBOARDING_SURVEY_VERSION,
      done: true,
    });
  });

  it('битый JSON не завершает опрос', () => {
    writeRaw('{ не json');
    expect(readOnboardingSurvey()).toEqual({
      version: ONBOARDING_SURVEY_VERSION,
      done: false,
    });
  });
});
