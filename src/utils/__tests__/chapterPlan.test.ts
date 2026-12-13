import { describe, it, expect } from 'vitest';
import {
  countCarriedPlanItems,
  countPlanItems,
  matchPlanBlock,
  mergePlanBlock,
  parseChapterPlan,
  planBlockStyle,
  planPreview,
} from '../chapterPlan';
import type { PlanBlockSegment } from '../chapterPlan';

const blocks = (segments: ReturnType<typeof parseChapterPlan>): PlanBlockSegment[] =>
  segments.filter((s): s is PlanBlockSegment => s.kind === 'block');

describe('parseChapterPlan', () => {
  it('распознаёт блоки, которые добавляет ContextPanel', () => {
    // Реальные строки из ContextPanel: итог — инлайн, ориентиры и задачи — списком.
    const plan = [
      'Итог прошлой главы: Виктор нашёл дневник смотрителя.',
      'Ориентиры из предыдущей главы:\n1. Проверить подвал маяка.\n2. Найти линзу Френеля.',
      'Задачи в работу (из идей главы 1):\n1. Поговорить с трактирщиком.\n2. Осмотреть рифы.',
    ].join('\n\n');

    const segments = parseChapterPlan(plan);
    expect(segments).toHaveLength(3);

    const [summary, guidelines, tasks] = blocks(segments);
    expect(summary.labelKey).toBe('previousSummary');
    expect(summary.items).toEqual([]);
    expect(summary.body).toBe('Виктор нашёл дневник смотрителя.');

    expect(guidelines.labelKey).toBe('previousGuidelines');
    expect(guidelines.items).toEqual(['Проверить подвал маяка.', 'Найти линзу Френеля.']);

    expect(tasks.labelKey).toBe('tasks');
    expect(tasks.label).toBe('Задачи в работу (из идей главы 1)');
    expect(tasks.items).toEqual(['Поговорить с трактирщиком.', 'Осмотреть рифы.']);
  });

  it('распознаёт блоки, которые добавляет WritingWorkspace', () => {
    const plan = [
      'Ориентир из идей Writer:\nСхватка с тенью у маяка.',
      'Идеи развития (из предложений Writer):\n1. Тайна линзы.\n2. Письмо из столицы.',
    ].join('\n\n');

    const [idea, development] = blocks(parseChapterPlan(plan));
    expect(idea.labelKey).toBe('ideas');
    expect(idea.body).toBe('Схватка с тенью у маяка.');
    expect(development.labelKey).toBe('ideas');
    expect(development.items).toEqual(['Тайна линзы.', 'Письмо из столицы.']);
  });

  it('поддерживает маркированные пункты наряду с нумерованными', () => {
    const plan = 'Задачи в работу:\n- Найти ключ.\n• Открыть дверь.\n1) Войти внутрь.';

    const [tasks] = blocks(parseChapterPlan(plan));
    expect(tasks.items).toEqual(['Найти ключ.', 'Открыть дверь.', 'Войти внутрь.']);
  });

  it('сохраняет свободный сгенерированный план как единый текстовый блок', () => {
    const plan =
      'Сцена открывается штормом.\n\nВиктор идёт к маяку и встречает тень. Конфликт обостряется, развязка — падение линзы.';

    const segments = parseChapterPlan(plan);
    expect(segments.every(s => s.kind === 'body')).toBe(true);
    expect(segments.map(s => (s.kind === 'body' ? s.text : '')).join('\n\n')).toBe(plan);
  });

  it('незнакомый заголовок становится нейтральным блоком, а не теряется', () => {
    const [segment] = parseChapterPlan('Вводная сцена: знакомство с героем.');

    expect(segment.kind).toBe('block');
    expect(segment.kind === 'block' && segment.label).toBe('Вводная сцена');
    expect(segment.kind === 'block' && segment.labelKey).toBe('other');
    expect(segment.kind === 'block' && segment.body).toBe('знакомство с героем.');
    expect(planBlockStyle('other').tone).toBe('neutral');
  });

  it('не считает заголовком строку с точкой внутри метки', () => {
    const plan = 'Герой вошёл в дом. Он увидел: пустой стол и свечу.';

    const [segment] = parseChapterPlan(plan);
    expect(segment.kind).toBe('body');
  });

  it('не считает блоком нумерованный список без метки', () => {
    const segments = parseChapterPlan('1. Первый пункт.\n2. Второй пункт.');

    expect(blocks(segments)).toHaveLength(0);
    expect(segments[0].kind).toBe('body');
  });

  it('разбирает несколько блоков подряд в исходном порядке', () => {
    const plan = [
      'Итог прошлой главы: погоня.',
      'Задачи в работу:\n1. Спрятаться.',
      'Идеи развития (из предложений Writer):\n1. Новый союзник.',
    ].join('\n\n');

    expect(blocks(parseChapterPlan(plan)).map(s => s.labelKey)).toEqual([
      'previousSummary',
      'tasks',
      'ideas',
    ]);
  });

  it('возвращает пустой массив для пустого ввода', () => {
    expect(parseChapterPlan('')).toEqual([]);
    expect(parseChapterPlan('   \n\n  ')).toEqual([]);
  });

  it('ничего не теряет: склейка сегментов воспроизводит исходный план', () => {
    const plan = [
      'Свободный план: сцена в порту.',
      'Итог прошлой главы: маяк погас.',
      'Размышления героя без структуры.',
    ].join('\n\n');

    const restored = parseChapterPlan(plan)
      .map(segment => (segment.kind === 'body' ? segment.text : segment.raw))
      .join('\n\n');

    expect(restored).toBe(plan);
  });

  it('сохраняет метку блока такой, какой она пришла в тексте', () => {
    const [segment] = parseChapterPlan('Задачи в работу:\n1. Начать.');

    expect(segment.kind === 'block' && segment.label).toBe('Задачи в работу');
    expect(segment.kind === 'block' && segment.raw).toBe('Задачи в работу:\n1. Начать.');
  });
});

describe('countPlanItems', () => {
  it('считает пункты блоков приложения, а не сами блоки', () => {
    const plan = [
      'Свободный текст плана.',
      'Итог прошлой главы: всё спокойно.',
      'Вводная сцена: знакомство.',
      'Задачи в работу:\n1. Уехать.',
    ].join('\n\n');

    // Итог — один пункт, задачи — один пункт, свободный и нераспознанный — 0.
    expect(countPlanItems(parseChapterPlan(plan))).toBe(2);
  });

  it('считает каждый пункт списка', () => {
    const plan = 'Задачи в работу:\n1. Уехать.\n2. Вернуться.\n3. Позвонить.';

    expect(countPlanItems(parseChapterPlan(plan))).toBe(3);
    expect(countCarriedPlanItems(parseChapterPlan(plan))).toBe(3);
  });

  it('отделяет ориентиры, перенесённые из идей', () => {
    const plan = [
      'Задачи в работу (из идей главы 1):\n1. Уехать.\n2. Вернуться.',
      'Ориентир из идей Writer:\nСхватка с тенью.',
    ].join('\n\n');

    expect(countPlanItems(parseChapterPlan(plan))).toBe(3);
    expect(countCarriedPlanItems(parseChapterPlan(plan))).toBe(2);
  });

  it('возвращает 0 для плана без блоков', () => {
    expect(countPlanItems(parseChapterPlan('Просто свободный текст.'))).toBe(0);
  });
});

describe('mergePlanBlock', () => {
  const tasks = (items: string[], annotation = '') =>
    `Задачи в работу${annotation}:\n${items.map((item, i) => `${i + 1}. ${item}`).join('\n')}`;

  it('дописывает блок в пустой план', () => {
    const block = tasks(['Уехать.', 'Вернуться.']);

    expect(mergePlanBlock('', block)).toBe(block);
  });

  it('дописывает блок другого типа в конец, не трогая текст пользователя', () => {
    const plan = 'Свободный план: сцена в порту.';
    const merged = mergePlanBlock(plan, tasks(['Уехать.']));

    expect(merged.startsWith(plan)).toBe(true);
    expect(merged).toContain('1. Уехать.');
  });

  it('сливает блок того же типа с дедупом пунктов', () => {
    const plan = tasks(['Уехать.', 'Вернуться.']);
    const merged = mergePlanBlock(plan, tasks(['Вернуться.', 'Позвонить.']));

    expect(merged).toBe(tasks(['Уехать.', 'Вернуться.', 'Позвонить.']));
  });

  it('повторный перенос тех же идей не меняет план', () => {
    const plan = tasks(['Уехать.', 'Вернуться.']);
    const once = mergePlanBlock(plan, tasks(['Уехать.', 'Вернуться.']));

    expect(once).toBe(plan);
    expect(mergePlanBlock(once, tasks(['Уехать.', 'Вернуться.']))).toBe(once);
  });

  it('не плодит второй блок «Задачи в работу»', () => {
    const plan = 'Свободный план: сцена в порту.\n\n' + tasks(['Уехать.']);
    const merged = mergePlanBlock(plan, tasks(['Позвонить.']));

    expect(merged.match(/Задачи в работу/g)).toHaveLength(1);
    expect(merged).toContain('1. Уехать.');
    expect(merged).toContain('2. Позвонить.');
  });

  it('сливает блок «Итог прошлой главы» по типу, сохраняя свободный текст', () => {
    const plan = 'Свободный план.\n\nИтог прошлой главы: маяк погас.';
    const merged = mergePlanBlock(plan, 'Итог прошлой главы: смотритель пропал.');

    expect(merged).toContain('Свободный план.');
    expect(merged).toContain('маяк погас.');
    expect(merged).toContain('смотритель пропал.');
    expect(merged.match(/Итог прошлой главы/g)).toHaveLength(1);
  });

  it('принимает несколько блоков за раз (мостик: итог + ориентиры)', () => {
    const block = 'Итог прошлой главы: маяк погас.\n\nОриентиры из предыдущей главы:\n1. Спуститься в подвал.';
    const merged = mergePlanBlock('Задачи в работу:\n1. Уехать.', block);

    expect(parseChapterPlan(merged).map(s => s.kind)).toEqual(['block', 'block', 'block']);
    expect(merged).toContain('1. Спуститься в подвал.');
  });

  it('пустой входящий блок не портит план', () => {
    expect(mergePlanBlock('План.', '   ')).toBe('План.');
    expect(mergePlanBlock('', '')).toBe('');
  });
});

describe('matchPlanBlock', () => {
  it('сопоставляет метку по началу строки без учёта регистра', () => {
    expect(matchPlanBlock('задачи в работу (из идей главы 3)')?.key).toBe('tasks');
    expect(matchPlanBlock('ОРИЕНТИР ИЗ ИДЕЙ WRITER')?.key).toBe('ideas');
  });

  it('возвращает null для неизвестной метки', () => {
    expect(matchPlanBlock('Вводная сцена')).toBeNull();
    expect(matchPlanBlock('   ')).toBeNull();
  });
});

describe('planPreview', () => {
  it('сворачивает переносы строк в один пробел', () => {
    expect(planPreview('Первая строка.\n\nВторая строка.')).toBe('Первая строка. Вторая строка.');
  });

  it('обрезает длинный текст и ставит многоточие', () => {
    const preview = planPreview('а'.repeat(200), 40);
    expect(preview).toHaveLength(40);
    expect(preview.endsWith('…')).toBe(true);
  });

  it('короткий текст не трогает', () => {
    expect(planPreview('Короткий план.', 40)).toBe('Короткий план.');
  });
});
