import { describe, expect, it } from 'vitest';
import type { MirrorSupport } from '../storage/mirrorIndex';
import {
  workspaceCopyLabel,
  type WorkspaceCopyStatus,
} from '../storage/workspaceCopyLabels';

/**
 * Тексты карточки «Копия всего пространства».
 *
 * Проверяется не вёрстка, а честность: канал папки один (браузерный), прежняя
 * фраза «этот браузер не даёт выбрать папку» осталась правдой только там, где
 * API действительно нет. Тест держит два обещания: браузеры не называются по
 * именам, а тумблер выключен там, где включение ничего не запустит.
 */

const support = (over: Partial<MirrorSupport> = {}): MirrorSupport => ({
  opfs: true,
  directoryPicker: true,
  browser: 'chromium',
  ...over,
});

const status = (kind: WorkspaceCopyStatus['kind'], over: Partial<WorkspaceCopyStatus> = {}) =>
  ({ kind, at: null, error: null, ...over }) as WorkspaceCopyStatus;

const NOW = Date.parse('2026-11-07T10:00:00Z');

describe('workspaceCopyLabel', () => {
  it('выключенная копия названа словами, а не пустотой', () => {
    const label = workspaceCopyLabel(
      { support: support(), enabled: false, status: status('idle'), copies: [], keep: 7 },
      NOW
    );

    expect(label.tone).toBe('muted');
    expect(label.text).toContain('выключена');
    // Включить её можно — тумблер значит что-то.
    expect(label.runnable).toBe(true);
  });

  it('браузер без выбора папки: причина названа, браузеры по именам — нет', () => {
    const label = workspaceCopyLabel(
      {
        support: support({ directoryPicker: false }),
        enabled: true,
        status: status('unsupported'),
        copies: [],
        keep: 7,
      },
      NOW
    );

    expect(label.tone).toBe('warning');
    expect(label.text).toContain('не даёт выбрать папку');
    expect(label.text).not.toContain('Safari');
    expect(label.text).not.toContain('Firefox');
    expect(label.runnable).toBe(false);
  });

  it('нет папки: выбор назван точкой входа, а не «где-то в настройках»', () => {
    const label = workspaceCopyLabel(
      { support: support(), enabled: true, status: status('no-folder'), copies: [], keep: 7 },
      NOW
    );

    expect(label.tone).toBe('warning');
    expect(label.text).toContain('Папка не выбрана');
    expect(label.text).toContain('Сохранение и копии');
    expect(label.runnable).toBe(true);
  });

  it('нет разрешения: сказано, чего именно ждёт браузер', () => {
    const label = workspaceCopyLabel(
      {
        support: support(),
        enabled: true,
        status: status('no-permission'),
        copies: [],
        keep: 7,
      },
      NOW
    );

    expect(label.tone).toBe('warning');
    expect(label.text).toContain('разрешения');
  });

  it('запись идёт: строка не обещает результат заранее', () => {
    const label = workspaceCopyLabel(
      { support: support(), enabled: true, status: status('saving'), copies: [], keep: 7 },
      NOW
    );

    expect(label.tone).toBe('muted');
    expect(label.text).toContain('Пишем');
  });

  it('ошибка названа причиной, а не «что-то пошло не так»', () => {
    const label = workspaceCopyLabel(
      {
        support: support(),
        enabled: true,
        status: status('error', { error: 'нет места' }),
        copies: [],
        keep: 7,
      },
      NOW
    );

    expect(label.tone).toBe('warning');
    expect(label.text).toContain('нет места');
  });

  it('снятая копия называет день и число копий в папке', () => {
    const label = workspaceCopyLabel(
      {
        support: support(),
        enabled: true,
        status: status('saved', { at: NOW }),
        copies: [{}, {}, {}],
        keep: 7,
      },
      NOW
    );

    expect(label.tone).toBe('success');
    expect(label.text).toContain('Последняя копия — сегодня в');
    expect(label.text).toContain('3 копии из 7');
  });
});
