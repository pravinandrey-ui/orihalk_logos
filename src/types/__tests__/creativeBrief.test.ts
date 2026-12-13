import { describe, it, expect } from 'vitest';
import {
  BRIEF_SECTIONS,
  MARKER_TO_KEY,
  buildBriefSectionContract,
  parseCreativeBrief,
  buildCreativeBriefContext,
  countRecognizedComponents,
  missingBriefComponents,
  unrecognizedBriefTail,
} from '../creativeBrief';

const SAMPLE = `1. В чём главный конфликт и что стоит на кону для героя?
Герой должен предать друга, чтобы спасти город. На кону — его честность.

2. Какая внутренняя арка у протагониста?
От циничного одиночки к человеку, готовому отвечать за других.

3. Какой финал был бы наиболее сильным?
Герой признаёт вину и остаётся с разрушенным городом, но живым.

4. Какие 3–5 поворотных событий ведут к финалу?
1) Раскрытие предательства наставника.
2) Пожар в порту.
3) Гибель союзника.

5. Какие сцены-крючки откроют каждую из первых глав?
- Погоня по крышам.
- Письмо без подписи.

6. Какие ключевые персонажи и какова их роль?
- Ирис — следователь, потерявшая брата.
- Виктор — предатель-наставник.

7. Какое место действия и сеттинг?
- Порт Кальвейн.
- Собор на холме.

8. Что в мире работает не так, как у нас?
Город платит временем за доступ к памяти.

9. Какие правила и запреты?
Нельзя вернуть чужое воспоминание; за нарушение — потеря своего.

10. Кто платит и чем?
Каждый пользователь платит часами своей жизни.

11. Какая игра повторяется?
Игроки торгуются за чужие воспоминания; выигрывает тот, кто отдаст больше себя.`;

describe('parseCreativeBrief', () => {
  it('parses all components from a structured answer', () => {
    const brief = parseCreativeBrief(SAMPLE);

    expect(brief.conflict).toContain('предать друга');
    expect(brief.mechanism).toContain('Город платит временем');
    expect(brief.rules).toContain('Нельзя вернуть чужое');
    expect(brief.cost).toContain('часами своей жизни');
    expect(brief.game).toContain('торгуются за чужие воспоминания');
    expect(brief.arc).toContain('циничного одиночки');
    expect(brief.finale).toContain('признаёт вину');
    expect(brief.turningPoints).toEqual([
      'Раскрытие предательства наставника.',
      'Пожар в порту.',
      'Гибель союзника.',
    ]);
    expect(brief.hooks).toEqual(['Погоня по крышам.', 'Письмо без подписи.']);
    expect(brief.characters).toEqual([
      'Ирис — следователь, потерявшая брата.',
      'Виктор — предатель-наставник.',
    ]);
    expect(brief.locations).toEqual(['Порт Кальвейн.', 'Собор на холме.']);
    expect(countRecognizedComponents(brief)).toBe(BRIEF_SECTIONS.length);
    expect(brief.raw).toBe(SAMPLE.trim());
  });

  it('keeps "Арка героя" as the arc and "Персонажи" as characters', () => {
    const brief = parseCreativeBrief(
      '## Арка героя\nОт циника к защитнику.\n\n## Персонажи\n- Ирис\n- Виктор'
    );
    expect(brief.arc).toContain('циника');
    expect(brief.characters).toEqual(['Ирис', 'Виктор']);
  });

  it('returns an empty brief for empty input', () => {
    const brief = parseCreativeBrief('   ');
    expect(brief.conflict).toBeUndefined();
    expect(countRecognizedComponents(brief)).toBe(0);
  });

  it('parses partial input', () => {
    const brief = parseCreativeBrief('1. Главный конфликт: месть за отца.');
    expect(brief.conflict).toContain('месть за отца');
    expect(brief.arc).toBeUndefined();
    expect(countRecognizedComponents(brief)).toBe(1);
  });

  it('does not treat keywords inside prose as sections', () => {
    const brief = parseCreativeBrief(
      'Конфликт героя внутренний, но он его скрывает от всех близких людей.'
    );
    expect(countRecognizedComponents(brief)).toBe(0);
  });
});

/**
 * Баг «распознано 6 из 7»: пункт «1. Иван — протагонист…» запускал фаззи-правило
 * `arc` (оно ловило «протагонист»), раздел переключался на арку, персонажи
 * оставались пустыми, а настоящий `## АРКА` потом игнорировался как уже открытый.
 */
describe('parseCreativeBrief: персонажи до арки', () => {
  it('шаблонный ответ в обычном порядке распознаётся полностью', () => {
    const reply = [
      '## КОНФЛИКТ',
      'Герой должен предать друга, чтобы спасти город.',
      '## МЕХАНИЗМ',
      'Город платит временем за доступ к памяти.',
      '## ПРАВИЛА',
      'Нельзя вернуть чужое воспоминание.',
      '## ЦЕНА',
      'Каждый платит часами своей жизни.',
      '## ИГРА',
      'Игроки торгуются за чужие воспоминания.',
      '## ПЕРСОНАЖИ',
      '1. Иван — протагонист, от циника к защитнику.',
      '2. Мария — наставница, которая скрывает правду.',
      '## АРКА',
      'От циничного одиночки к человеку, готовому отвечать за других.',
      '## ФИНАЛ',
      'Герой признаёт вину и остаётся с разрушенным городом.',
      '## ПОВОРОТЫ',
      '1. Раскрытие предательства наставника.',
      '## КРЮЧКИ',
      '1. Погоня по крышам.',
      '## ЛОКАЦИИ',
      '1. Порт Кальвейн — туманная гавань.',
    ].join('\n');

    const brief = parseCreativeBrief(reply);

    expect(countRecognizedComponents(brief)).toBe(BRIEF_SECTIONS.length);
    expect(brief.characters).toEqual([
      'Иван — протагонист, от циника к защитнику.',
      'Мария — наставница, которая скрывает правду.',
    ]);
    expect(brief.arc).toContain('циничного одиночки');
    expect(missingBriefComponents(brief)).toEqual([]);
    expect(unrecognizedBriefTail(brief)).toBeNull();
  });

  it('пункт списка с «протагонист» остаётся содержимым текущего раздела', () => {
    const brief = parseCreativeBrief(
      '## ПЕРСОНАЖИ\n1. Иван — протагонист.\n2. Мария — наставница.\n## ЛОКАЦИИ\n1. Порт.'
    );

    expect(brief.characters).toEqual(['Иван — протагонист.', 'Мария — наставница.']);
    expect(brief.arc).toBeUndefined();
    expect(brief.locations).toEqual(['Порт.']);
  });

  it('проза «Арка героя внутренняя…» не становится заголовком при открытом разделе', () => {
    const brief = parseCreativeBrief(
      '## КОНФЛИКТ\nМесть за отца.\nАрка героя внутренняя и почти незаметная, она проявляется в мелочах.'
    );

    expect(brief.arc).toBeUndefined();
    expect(brief.conflict).toContain('Месть за отца.');
    expect(brief.conflict).toContain('Арка героя внутренняя');
  });

  it('пустой раздел честно попадает в «не распознано»', () => {
    const brief = parseCreativeBrief('## ПЕРСОНАЖИ\n\n## АРКА\nОт циника к защитнику.');

    expect(brief.characters).toBeUndefined();
    expect(missingBriefComponents(brief)).toContain('Персонажи');
    expect(unrecognizedBriefTail(brief)).toBe('не распознано: Персонажи');
  });

  it('для пустого брифа не выдумывает список отсутствующего', () => {
    expect(missingBriefComponents(null)).toEqual([]);
    expect(unrecognizedBriefTail(null)).toBeNull();
  });
});

/**
 * Хвост счётчика отвечает на вопрос «что автор заявил, но парсер не осилил»,
 * а не «чего в брифе нет вообще» (на это отвечают чипы мастера).
 */
describe('unrecognizedBriefTail: заявлено, но пусто', () => {
  it('раздел, которого нет в тексте, в хвост не попадает', () => {
    const brief = parseCreativeBrief('## АРКА\nОт циника к защитнику.');

    // Чипы мастера по-прежнему видят все отсутствующие разделы.
    expect(missingBriefComponents(brief)).toHaveLength(BRIEF_SECTIONS.length - 1);
    expect(countRecognizedComponents(brief)).toBe(1);
    // А хвост счётчика молчит: заявленных и пустых разделов здесь нет.
    expect(unrecognizedBriefTail(brief)).toBeNull();
  });

  it('бриф без raw перечисляет всё пустое (обратная совместимость)', () => {
    expect(unrecognizedBriefTail({ conflict: 'Месть за отца.' })).toBe(
      'не распознано: Механизм мира, Правила и запреты, Цена, Игра, Арка героя, Финал, Поворотные события, Сцены-крючки, Персонажи, Локации'
    );
  });
});

describe('buildCreativeBriefContext', () => {
  const brief = parseCreativeBrief(SAMPLE);

  it('full scope includes every component', () => {
    const ctx = buildCreativeBriefContext(brief, 'full');
    expect(ctx).toContain('предать друга');
    expect(ctx).toContain('Поворотные события');
    expect(ctx).toContain('Сцены-крючки');
    expect(ctx).toContain('Ключевые персонажи');
    expect(ctx).toContain('Ирис');
    expect(ctx).toContain('Места действия');
    expect(ctx).toContain('Порт Кальвейн');
  });

  it('returns an empty string without a brief', () => {
    expect(buildCreativeBriefContext(undefined, 'full')).toBe('');
  });
});

/** Ответ чата в том виде, который просит контракт: метка + под-элементы. */
const MARKED_REPLY = `## КОНФЛИКТ
Герой должен предать друга, чтобы спасти город.
## МЕХАНИЗМ
Город платит временем за доступ к памяти.
## ПРАВИЛА
Нельзя вернуть чужое воспоминание.
## ЦЕНА
Каждый платит часами своей жизни.
## ИГРА
Игроки торгуются за чужие воспоминания.
## АРКА
От циника к защитнику.
## ФИНАЛ
Герой признаёт вину и остаётся с разрушенным городом.
## ПОВОРОТЫ
1. Раскрытие предательства наставника.
2. Пожар в порту.
## КРЮЧКИ
1. Погоня по крышам.
2. Письмо без подписи.
## ПЕРСОНАЖИ
1. Иван — протагонист.
2. Мария — наставница.
## ЛОКАЦИИ
1. Порт Кальвейн — туманная гавань.
2. Собор на холме — место встречи.`;

describe('brief section contract', () => {
  it('содержит метку и образец строки для всех разделов', () => {
    const contract = buildBriefSectionContract();

    expect(BRIEF_SECTIONS).toHaveLength(11);
    for (const section of BRIEF_SECTIONS) {
      expect(contract).toContain(section.marker);
      expect(contract).toContain(section.template[0]);
      // Метка из контракта раскладывается в свой ключ разбора.
      expect(MARKER_TO_KEY[section.marker.replace(/^##\s*/, '')]).toBe(section.key);
    }
  });

  it('знает синонимы меток', () => {
    expect(MARKER_TO_KEY['ПОВОРОТЫ']).toBe('turningPoints');
    expect(MARKER_TO_KEY['ПОВОРОТНЫЕ СОБЫТИЯ']).toBe('turningPoints');
    expect(MARKER_TO_KEY['СЦЕНЫ-КРЮЧКИ']).toBe('hooks');
    expect(MARKER_TO_KEY['ГЕРОИ']).toBe('characters');
    expect(MARKER_TO_KEY['ЛОКАЦИИ']).toBe('locations');
    expect(MARKER_TO_KEY['МЕСТА ДЕЙСТВИЯ']).toBe('locations');
  });
});

describe('parseCreativeBrief: точные метки разделов', () => {
  it('разбирает канонический формат контракта целиком', () => {
    const brief = parseCreativeBrief(MARKED_REPLY);

    expect(countRecognizedComponents(brief)).toBe(BRIEF_SECTIONS.length);
    expect(brief.conflict).toContain('предать друга');
    expect(brief.arc).toContain('циника');
    expect(brief.finale).toContain('признаёт вину');
    expect(brief.turningPoints).toEqual([
      'Раскрытие предательства наставника.',
      'Пожар в порту.',
    ]);
    expect(brief.hooks).toEqual(['Погоня по крышам.', 'Письмо без подписи.']);
    expect(brief.characters).toEqual(['Иван — протагонист.', 'Мария — наставница.']);
    expect(brief.locations).toEqual([
      'Порт Кальвейн — туманная гавань.',
      'Собор на холме — место встречи.',
    ]);
  });

  it('понимает метку с двоеточием, в скобках и жирным начертанием', () => {
    const brief = parseCreativeBrief(
      [
        'КОНФЛИКТ: месть за отца.',
        '[ФИНАЛ]',
        'Герой сдаётся.',
        '**ПОВОРОТЫ**',
        '- Находит карту.',
        '- Союзник предаёт.',
      ].join('\n')
    );

    expect(brief.conflict).toBe('месть за отца.');
    expect(brief.finale).toContain('сдаётся');
    expect(brief.turningPoints).toEqual(['Находит карту.', 'Союзник предаёт.']);
  });

  it('делит под-элементы по «;» и «·» и убирает дубли', () => {
    const brief = parseCreativeBrief(
      [
        'ПОВОРОТНЫЕ СОБЫТИЯ',
        '1. Находит карту',
        '2. Союзник предаёт',
        'СЦЕНЫ-КРЮЧКИ',
        'Погоня по крышам; Письмо без подписи',
        'МЕСТА ДЕЙСТВИЯ',
        '- Порт Кальвейн',
        '- Порт Кальвейн',
      ].join('\n')
    );

    expect(brief.turningPoints).toEqual(['Находит карту', 'Союзник предаёт']);
    expect(brief.hooks).toEqual(['Погоня по крышам', 'Письмо без подписи']);
    expect(brief.locations).toEqual(['Порт Кальвейн']);
  });

  it('разбирает список, перечисленный в одной строке через «·»', () => {
    const brief = parseCreativeBrief(
      '## ПЕРСОНАЖИ\nИван — протагонист · Мария — наставница · Виктор — предатель'
    );

    expect(brief.characters).toEqual([
      'Иван — протагонист',
      'Мария — наставница',
      'Виктор — предатель',
    ]);
  });
});

/**
 * Сбой реального прогона «Ночной смены в Марене»: вторая фраза описания,
 * вынесенная на отдельную строку, разбиралась как ещё один персонаж. Из-за
 * этого в Библии появлялись «через её потерю снов…» и «она не враг…».
 */
const MULTILINE_BRIEF = `## КОНФЛИКТ
Аркадий должен выбрать между чистовиком Марены и памятью дочери.

## ПЕРСОНАЖИ
Аркадий — учитель математики в школе №6, отец Полины. Он подписал договор с Мареной.
Вера — хранительница памяти, которая знает цену чистовика.
через её потерю снов он понимает цену «исправления».
Кира — наставница, работающая с памятью исчезнувших миров.
она не враг, а живая шкала потери.
Марина — коллега Аркадия, хранящая его тайну.
Полина — дочь Аркадия, ученица 6-Б.
Гриша — одноклассник Полины.
Аскольд — странник из исчезнувшего мира.

## ЛОКАЦИИ
Школа №6 — место работы Аркадия.
Полевая, 44 — кухня, где он не может вернуть вкус чая.
Причал Теоремы — место подписания договора.
Марена — город, который платит памятью.
Клиника — место, где Вера хранит чужие сны.
Кладбище — место встречи с Аскольдом.`;

describe('parseCreativeBrief: многострочные описания', () => {
  const fragmentStart = /^(он|она|они|его|её|ее|их|это|через|поэтому|но|а|и|когда|пока|чтобы)\b/i;

  it('продолжение описания не становится новой сущностью', () => {
    const brief = parseCreativeBrief(MULTILINE_BRIEF);

    expect(brief.characters).toHaveLength(7);
    expect(brief.locations).toHaveLength(6);
    for (const item of [...(brief.characters || []), ...(brief.locations || [])]) {
      expect(item).not.toMatch(fragmentStart);
    }
    expect(brief.characters?.find(item => item.startsWith('Вера'))).toContain(
      'через её потерю снов он понимает цену «исправления».'
    );
    expect(brief.characters?.find(item => item.startsWith('Кира'))).toContain(
      'она не враг, а живая шкала потери.'
    );
  });

  it('продолжение без маркера приклеивается к предыдущему пункту списка', () => {
    const brief = parseCreativeBrief(
      [
        '## ПЕРСОНАЖИ',
        '1. Вера — хранительница памяти.',
        'через её потерю снов он понимает цену «исправления».',
        '2. Кира — наставница.',
        '3. Аркадий — учитель.',
      ].join('\n')
    );

    expect(brief.characters).toEqual([
      'Вера — хранительница памяти. через её потерю снов он понимает цену «исправления».',
      'Кира — наставница.',
      'Аркадий — учитель.',
    ]);
  });

  it('нумерованный или маркированный пункт с местоимением остаётся отдельным', () => {
    const brief = parseCreativeBrief(
      [
        '## ПЕРСОНАЖИ',
        '1. Вера — хранительница.',
        '2. Она — живая шкала потери.',
        '- Он — наставник.',
      ].join('\n')
    );

    expect(brief.characters).toEqual([
      'Вера — хранительница.',
      'Она — живая шкала потери.',
      'Он — наставник.',
    ]);
  });
});
