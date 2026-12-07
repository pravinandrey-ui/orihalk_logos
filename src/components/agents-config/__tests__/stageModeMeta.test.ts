import { describe, expect, it } from 'vitest';
import { KIND_META, KIND_OPTIONS, KIND_TO_ICON, MODE_META, MODE_OPTIONS } from '../stageModeMeta';
import { PIPELINE_STAGE_KIND_LABELS, STAGE_ICON_OPTIONS } from '../../../types/pipeline';
import { iconForStage } from '../../workspace/stageIcons';

/**
 * Стражи реестров полей этапа.
 *
 * «Тип» и «Режим» собираются из этих карт: забытая запись — это пустое поле в
 * конструкторе пайплайнов. Отдельного поля «Иконка» больше нет — глиф выводится
 * из типа (`KIND_TO_ICON`), поэтому проверяется и полнота этой карты: иначе
 * смена типа оставила бы этап со старым глифом.
 */
describe('реестры полей этапа', () => {
  it('у каждого типа этапа есть иконка и человеческая подпись', () => {
    for (const kind of KIND_OPTIONS) {
      const meta = KIND_META[kind];
      expect(meta, `нет KIND_META для «${kind}»`).toBeTruthy();
      expect(meta.icon).toBeTruthy();
      expect(meta.label).toBe(PIPELINE_STAGE_KIND_LABELS[kind]);
    }
    expect(Object.keys(KIND_META).sort()).toEqual([...KIND_OPTIONS].sort());
  });

  it('глиф выводится из типа: карта покрывает все типы и её значения допустимы', () => {
    for (const kind of KIND_OPTIONS) {
      const icon = KIND_TO_ICON[kind];
      expect(icon, `нет KIND_TO_ICON для «${kind}»`).toBeTruthy();
      expect(STAGE_ICON_OPTIONS).toContain(icon);
    }
    expect(Object.keys(KIND_TO_ICON).sort()).toEqual([...KIND_OPTIONS].sort());
  });

  it('глиф типа берётся из реестра смыслов, а не из второго набора', () => {
    // До 0.5.46 «Тип» рисовал свои `ListTodo`/`PenTool`/…, а чипс — глиф из
    // `iconForStage`: один смысл выглядел двумя иконками.
    for (const kind of KIND_OPTIONS) {
      expect(KIND_META[kind].icon).toBe(iconForStage(KIND_TO_ICON[kind]));
    }
  });

  it('у каждого режима есть подпись и иконка', () => {
    for (const mode of MODE_OPTIONS) {
      const meta = MODE_META[mode];
      expect(meta, `нет MODE_META для «${mode}»`).toBeTruthy();
      expect(meta.icon).toBeTruthy();
      expect(meta.label.length).toBeGreaterThan(0);
    }
  });
});
