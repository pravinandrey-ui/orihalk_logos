import { describe, it, expect } from 'vitest';
import { createRunEvent } from '../runEvents';
import {
  isQuietNow,
  planRunNotification,
  selectUrgentEvent,
  RUN_NOTIFY_PRIORITY,
} from '../runNotifications';

const BASE = 1_700_000_000_000;

/** Контекст по умолчанию: вкладка открыта, тумблер выключен, тишины нет. */
const visible = { hidden: false, notifyWhenHidden: false, muted: false };

describe('runNotifications', () => {
  it('пауза побеждает предупреждение по приоритету', () => {
    const events = [
      createRunEvent({ kind: 'warning', text: 'обрыв главы', at: BASE }),
      createRunEvent({ kind: 'pause', text: 'Замечания → ревизия', at: BASE + 10 }),
      createRunEvent({ kind: 'error', text: 'провайдер 500', at: BASE + 20 }),
    ];

    expect(selectUrgentEvent(events)?.kind).toBe('pause');
    expect(RUN_NOTIFY_PRIORITY.pause).toBeGreaterThan(RUN_NOTIFY_PRIORITY.error);
  });

  it('пауза при открытой вкладке даёт тост, а не браузерное уведомление', () => {
    const plan = planRunNotification(
      createRunEvent({ kind: 'pause', text: 'Идеи → глава 5', at: BASE }),
      visible
    );

    expect(plan.pause).toBe(true);
    expect(plan.toast).toBe(true);
    expect(plan.browser).toBe(false);
  });

  it('пауза при скрытой вкладке уходит в браузер, только если тумблер включён', () => {
    const event = createRunEvent({ kind: 'pause', text: 'Идеи → глава 5', at: BASE });

    expect(
      planRunNotification(event, { hidden: true, notifyWhenHidden: false, muted: false }).browser
    ).toBe(false);
    expect(
      planRunNotification(event, { hidden: true, notifyWhenHidden: true, muted: false }).browser
    ).toBe(true);
  });

  it('тишина гасит тосты и браузер', () => {
    const pause = createRunEvent({ kind: 'pause', text: 'Идеи → глава 5', at: BASE });
    const plan = planRunNotification(pause, { hidden: true, notifyWhenHidden: true, muted: true });

    expect(plan.toast).toBe(false);
    expect(plan.browser).toBe(false);
    // Пауза всё равно остаётся паузой: её строка в доке обязательна.
    expect(plan.pause).toBe(true);
  });

  it('тишина не отменяет саму паузу в интерфейсе', () => {
    const plan = planRunNotification(
      createRunEvent({ kind: 'pause', text: 'Нужен план финала', at: BASE }),
      { hidden: false, notifyWhenHidden: false, muted: true }
    );

    expect(plan.pause).toBe(true);
  });

  it('предупреждения не всплывают тостом — они копятся счётчиком', () => {
    const plan = planRunNotification(
      createRunEvent({ kind: 'warning', text: 'Мир: нет цитаты', at: BASE }),
      visible
    );

    expect(plan.toast).toBe(false);
    expect(plan.browser).toBe(false);
  });

  it('ошибка молчит, если её уже показали инлайн', () => {
    const event = createRunEvent({ kind: 'error', text: 'провайдер 500', at: BASE });

    expect(planRunNotification(event, visible).toast).toBe(true);
    expect(planRunNotification(event, { ...visible, shownInline: true }).toast).toBe(false);
  });

  it('тишина считается по времени, а не по флагу', () => {
    expect(isQuietNow(BASE + 60_000, BASE)).toBe(true);
    expect(isQuietNow(BASE - 1, BASE)).toBe(false);
    expect(isQuietNow(null, BASE)).toBe(false);
  });

  it('выбор «после ухода фокуса» отбрасывает старые события', () => {
    const events = [
      createRunEvent({ kind: 'pause', text: 'старая пауза', at: BASE }),
      createRunEvent({ kind: 'warning', text: 'свежее предупреждение', at: BASE + 5_000 }),
    ];

    expect(selectUrgentEvent(events, BASE + 1_000)?.text).toBe('свежее предупреждение');
  });
});
