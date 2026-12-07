import { beforeEach, describe, expect, it } from 'vitest';
import {
  gateConsentAllowsAssessment,
  getGateConsent,
  resetGateConsent,
  resolveGateConsent,
  shouldAskGateConsent,
} from '../gateConsent';

beforeEach(() => resetGateConsent());

describe('согласие на оценку ревизии («гейт качества»)', () => {
  it('по умолчанию спрашиваем каждый раз', () => {
    expect(getGateConsent()).toBe('ask');
    expect(shouldAskGateConsent()).toBe(true);
    expect(gateConsentAllowsAssessment()).toBe(true);
  });

  it('разовый ответ не меняет режим сессии', () => {
    expect(resolveGateConsent('assess')).toBe(true);
    expect(getGateConsent()).toBe('ask');
    expect(resolveGateConsent('skip')).toBe(false);
    expect(getGateConsent()).toBe('ask');
  });

  it('«Оценить» + «больше не спрашивать» — оценивать всегда и молча', () => {
    expect(resolveGateConsent('assess', true)).toBe(true);
    expect(getGateConsent()).toBe('always');
    expect(shouldAskGateConsent()).toBe(false);
    expect(gateConsentAllowsAssessment()).toBe(true);
  });

  it('«Без оценки» + «больше не спрашивать» — оценку больше не предлагаем', () => {
    expect(resolveGateConsent('skip', true)).toBe(false);
    expect(getGateConsent()).toBe('never');
    expect(shouldAskGateConsent()).toBe(false);
    expect(gateConsentAllowsAssessment()).toBe(false);
  });
});
