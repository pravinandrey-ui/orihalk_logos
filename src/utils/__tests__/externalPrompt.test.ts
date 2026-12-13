import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  BRIEF_IDEA_PROMPT_PLACEHOLDERS,
  DEFAULT_BRIEF_IDEA_PROMPT_TEMPLATE,
  DEFAULT_CUSTOM_STYLE_PROMPT_TEMPLATE,
  DEFAULT_EXTERNAL_PROMPT_TEMPLATE,
  EXTERNAL_PROMPT_PLACEHOLDERS,
  EXTERNAL_PROMPT_PRESETS,
  STYLE_PROMPT_PLACEHOLDERS,
  applyExternalPromptTemplate,
  buildBriefIdeaPrompt,
  buildCustomStylePrompt,
  buildExternalPrompt,
  buildStylePresetsPrompt,
  collapseEmptyLines,
  detectResponseFormat,
  dropEmptyLines,
  parseExternalResponse,
  findUnknownPlaceholders,
  getExternalChatLinks,
  estimateTokensForExternal,
  splitChatsByAvailability,
  validateExternalPromptTemplate,
  validatePromptTemplate,
  type CustomStylePromptContext,
} from '../externalPrompt';
import {
  RECOMMENDED_CHATS_COLLAPSED_COUNT,
  getCollapsedChats,
} from '../../data/externalChats';
import { buildBriefSectionContract } from '../../types/creativeBrief';
import { EXTERNAL_CHATS } from '../../data/externalChats';
import { stubWebStorage } from '../../test/helpers/storage';

beforeEach(() => {
  stubWebStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('buildExternalPrompt', () => {
  it('joins the instruction and task sections with the separator', () => {
    const prompt = buildExternalPrompt('СИСТЕМА', 'ЗАДАЧА');

    expect(prompt).toContain('[ИНСТРУКЦИЯ ДЛЯ АССИСТЕНТА]');
    expect(prompt).toContain('[ЗАДАЧА И КОНТЕКСТ]');
    expect(prompt).toContain('==========');
  });

  it('keeps the system section before the user section', () => {
    const prompt = buildExternalPrompt('СИСТЕМА', 'ЗАДАЧА');

    expect(prompt.indexOf('СИСТЕМА')).toBeGreaterThanOrEqual(0);
    expect(prompt.indexOf('СИСТЕМА')).toBeLessThan(prompt.indexOf('ЗАДАЧА'));
  });

  it('trims inputs and survives empty ones', () => {
    const prompt = buildExternalPrompt('  СИСТЕМА  ', '  ЗАДАЧА  ');

    expect(prompt).toContain('[ИНСТРУКЦИЯ ДЛЯ АССИСТЕНТА]\nСИСТЕМА');
    expect(prompt).toContain('[ЗАДАЧА И КОНТЕКСТ]\nЗАДАЧА');

    expect(() => buildExternalPrompt('', '')).not.toThrow();
    expect(buildExternalPrompt('', '')).toContain('==========');
  });
});

describe('detectResponseFormat', () => {
  it('treats objects and arrays as json', () => {
    expect(detectResponseFormat('{"a":1}')).toBe('json');
    expect(detectResponseFormat('  [1, 2, 3]')).toBe('json');
  });

  it('detects a json markdown fence', () => {
    expect(detectResponseFormat('Вот ответ:\n```json\n{"a":1}\n```')).toBe('json');
  });

  it('falls back to text for prose and empty input', () => {
    expect(detectResponseFormat('Это обычный художественный текст.')).toBe('text');
    expect(detectResponseFormat('')).toBe('text');
  });
});

describe('parseExternalResponse', () => {
  const writerAnswer = [
    'Начало главы. Он вошёл в комнату и огляделся.',
    '',
    'Саммари: Герой входит в комнату и находит письмо.',
    'Идеи для следующей главы:',
    '1. Герой читает письмо и узнаёт правду.',
    '2. В комнату врывается незнакомец.',
  ].join('\n');

  it('splits a text answer with a meta block into prose and meta', () => {
    const parsed = parseExternalResponse(writerAnswer, 'text');

    expect(parsed.text).toContain('Он вошёл в комнату');
    expect(parsed.text).not.toContain('Саммари:');
    expect(parsed.meta?.summary).toContain('находит письмо');
    expect(parsed.meta?.ideas).toHaveLength(2);
    expect(parsed.meta?.ideas?.[0]).toContain('читает письмо');
  });

  it('returns cleaned prose and no meta when there is no meta block', () => {
    const parsed = parseExternalResponse('Просто чистый текст главы без блока метаданных.', 'text');

    expect(parsed.text).toBe('Просто чистый текст главы без блока метаданных.');
    expect(parsed.meta).toBeUndefined();
  });

  it('parses json wrapped in a fence with surrounding prose', () => {
    const raw = 'Готовый результат:\n```json\n{"score": 90, "issues": []}\n```\nГотово.';
    const parsed = parseExternalResponse(raw, 'json');

    expect(parsed.json).toEqual({ score: 90, issues: [] });
  });

  it('throws on a broken json answer', () => {
    expect(() => parseExternalResponse('Полностью мусорный ответ без JSON.', 'json')).toThrow();
  });

  it('auto-detects the format when none is passed', () => {
    const asJson = parseExternalResponse('{"a":1}');
    expect(asJson.json).toEqual({ a: 1 });

    const asText = parseExternalResponse('Обычная проза.');
    expect(asText.text).toBe('Обычная проза.');
  });
});

describe('getExternalChatLinks', () => {
  it('returns every chat with directly-available ones first', () => {
    const chats = getExternalChatLinks();

    expect(chats).toHaveLength(EXTERNAL_CHATS.length);

    const firstRestricted = chats.findIndex(c => c.availability === 'restricted');
    if (firstRestricted !== -1) {
      expect(chats.slice(firstRestricted).every(c => c.availability === 'restricted')).toBe(true);
    }
  });

  it('puts chats matching the agent ahead of the rest', () => {
    const chats = getExternalChatLinks('writer');
    const firstMatch = chats.findIndex(c => c.bestFor.includes('writer'));
    const firstOther = chats.findIndex(c => !c.bestFor.includes('writer'));

    expect(firstMatch).toBe(0);
    expect(firstOther).toBeGreaterThan(firstMatch);
  });

  it('puts the preferred chat first even when it requires a proxy', () => {
    const chats = getExternalChatLinks('writer', 'claude');

    expect(chats[0].id).toBe('claude');
    expect(chats[0].availability).toBe('restricted');
    expect(chats[0].bestFor.includes('writer')).toBe(true);
  });

  it('honours a preferred chat that does not match the agent', () => {
    const chats = getExternalChatLinks('writer', 'chatglm');

    expect(chats[0].id).toBe('chatglm');
    expect(chats[0].bestFor.includes('writer')).toBe(false);
  });
});

describe('splitChatsByAvailability', () => {
  it('groups chats by availability and keeps the input order inside a group', () => {
    const groups = splitChatsByAvailability(getExternalChatLinks('writer', 'claude'));

    expect(groups.ru.length + groups.restricted.length).toBe(EXTERNAL_CHATS.length);
    expect(groups.ru.every(c => c.availability === 'ru')).toBe(true);
    expect(groups.restricted.every(c => c.availability === 'restricted')).toBe(true);
    // «Любимый» прокси-чат остаётся первым внутри своей группы.
    expect(groups.restricted[0].id).toBe('claude');
  });

  it('keeps an empty group as an empty array', () => {
    const onlyRu = getExternalChatLinks().filter(c => c.availability === 'ru');
    const groups = splitChatsByAvailability(onlyRu);

    expect(groups.restricted).toEqual([]);
    expect(groups.ru).toHaveLength(onlyRu.length);
  });
});

describe('collapsed recommended chats', () => {
  it('fills the collapsed slice with the preferred chat and bestFor matches', () => {
    const collapsed = getExternalChatLinks('writer', 'claude').slice(
      0,
      RECOMMENDED_CHATS_COLLAPSED_COUNT
    );

    expect(collapsed).toHaveLength(RECOMMENDED_CHATS_COLLAPSED_COUNT);
    expect(collapsed[0].id).toBe('claude');
    expect(collapsed.slice(1).every(c => c.bestFor.includes('writer'))).toBe(true);
  });

  it('lists directly-available chats before proxy ones when there is no preferred chat', () => {
    const collapsed = getExternalChatLinks('writer').slice(0, RECOMMENDED_CHATS_COLLAPSED_COUNT);
    const firstRestricted = collapsed.findIndex(c => c.availability === 'restricted');

    if (firstRestricted !== -1) {
      expect(collapsed.slice(firstRestricted).every(c => c.availability === 'restricted')).toBe(
        true
      );
    }
  });

  it('показывает ровно два чата в свёрнутом виде', () => {
    expect(RECOMMENDED_CHATS_COLLAPSED_COUNT).toBe(2);
    expect(getCollapsedChats('writer', 'deepseek')).toHaveLength(2);
  });

  it('всегда включает выбранный чат, даже если он не в топе рекомендаций', () => {
    const collapsed = getCollapsedChats('writer', 'chatglm');

    expect(collapsed[0].id).toBe('chatglm');
    expect(collapsed).toHaveLength(RECOMMENDED_CHATS_COLLAPSED_COUNT);
  });

  it('ставит на второе место подходящий агенту чат из доступных напрямую', () => {
    const collapsed = getCollapsedChats('writer', 'deepseek');

    expect(collapsed[0].id).toBe('deepseek');
    expect(collapsed[1].bestFor).toContain('writer');
    expect(collapsed[1].availability).toBe('ru');
  });

  it('не повторяет чаты в свёрнутом списке', () => {
    const ids = getCollapsedChats('writer', 'deepseek').map(chat => chat.id);

    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('estimateTokensForExternal', () => {
  it('is zero for an empty prompt', () => {
    expect(estimateTokensForExternal('')).toBe(0);
  });

  it('does not decrease as more text is added', () => {
    const short = estimateTokensForExternal('Привет');
    const long = estimateTokensForExternal('Привет, это довольно длинный промпт для внешнего чата.');

    expect(long).toBeGreaterThanOrEqual(short);
  });
});

describe('external prompt templates', () => {
  it('exposes the four documented placeholders', () => {
    const tokens = EXTERNAL_PROMPT_PLACEHOLDERS.map(p => p.token);
    expect(tokens).toEqual(['{{system}}', '{{user}}', '{{agentName}}', '{{chatName}}']);
  });

  it('validates that a template exists and contains {{user}}', () => {
    expect(validateExternalPromptTemplate(DEFAULT_EXTERNAL_PROMPT_TEMPLATE).ok).toBe(true);
    expect(validateExternalPromptTemplate('').ok).toBe(false);
    expect(validateExternalPromptTemplate('   ').ok).toBe(false);
    expect(validateExternalPromptTemplate(42).ok).toBe(false);

    const missing = validateExternalPromptTemplate('Обёртка без плейсхолдера');
    expect(missing.ok).toBe(false);
    expect(missing.error).toContain('{{user}}');
  });

  it('flags unknown placeholders but does not block saving', () => {
    expect(findUnknownPlaceholders(DEFAULT_EXTERNAL_PROMPT_TEMPLATE)).toEqual([]);
    expect(findUnknownPlaceholders('{{system}} {{user}} {{agentName}} {{chatName}}')).toEqual([]);

    // Типичная опечатка в регистре и «пустые» токены; дубликаты схлопываются.
    expect(findUnknownPlaceholders('{{ }} {{}} {{{user}}} {{User}} {{User}}')).toEqual([
      '{{ }}',
      '{{}}',
      '{{User}}',
    ]);

    // Предупреждение — совет, а не запрет: валидатор такие шаблоны пропускает.
    expect(validateExternalPromptTemplate('{{User}} {{user}}').ok).toBe(true);
    expect(findUnknownPlaceholders('')).toEqual([]);
  });

  it('expands placeholders and leaves unknown tokens alone', () => {
    expect(
      applyExternalPromptTemplate('{{system}}|{{user}}|{{agentName}}|{{chatName}}', {
        system: 'S',
        user: 'U',
        agentName: 'Writer',
        chatName: 'DeepSeek',
      })
    ).toBe('S|U|Writer|DeepSeek');

    // Без данных об имени — пустая строка, шаблон не ломается.
    expect(applyExternalPromptTemplate('{{agentName}}', { system: '', user: '' })).toBe('');
  });

  it('does not interpret replacement specials from the substituted text', () => {
    expect(
      applyExternalPromptTemplate('{{user}}', { system: '', user: "$& $' $1 остаётся как есть" })
    ).toBe("$& $' $1 остаётся как есть");
  });

  it('keeps the legacy output when called without options', () => {
    const prompt = buildExternalPrompt('СИС', 'ЮЗЕР');
    expect(prompt).toBe(
      `[ИНСТРУКЦИЯ ДЛЯ АССИСТЕНТА]\nСИС\n\n==========\n\n[ЗАДАЧА И КОНТЕКСТ]\nЮЗЕР`
    );
  });

  it('applies a valid custom template with agent and chat names', () => {
    const prompt = buildExternalPrompt('СИС', 'ЮЗЕР', {
      template: '<<{{chatName}}/{{agentName}}>>\n{{system}}\n--\n{{user}}',
      agentName: 'Writer',
      chatName: 'DeepSeek',
    });

    expect(prompt).toBe('<<DeepSeek/Writer>>\nСИС\n--\nЮЗЕР');
  });

  it('falls back to the default template and warns when {{user}} is missing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    let prompt = '';
    expect(() => {
      prompt = buildExternalPrompt('СИС', 'ЮЗЕР', { template: 'Шаблон без плейсхолдера' });
    }).not.toThrow();

    expect(prompt).toContain('[ИНСТРУКЦИЯ ДЛЯ АССИСТЕНТА]');
    expect(prompt).toContain('[ЗАДАЧА И КОНТЕКСТ]');
    expect(warn).toHaveBeenCalled();

    warn.mockRestore();
  });
});

describe('getExternalPromptTemplate resolution (per-chat → global → default)', () => {
  it('resolves the custom, global and default templates in order', async () => {
    const { useSettingsStore } = await import('../../stores/useSettingsStore');
    const store = useSettingsStore.getState();

    // Нет настроек — дефолт.
    expect(store.getExternalPromptTemplate('deepseek')).toBe(DEFAULT_EXTERNAL_PROMPT_TEMPLATE);
    expect(store.getExternalPromptTemplate()).toBe(DEFAULT_EXTERNAL_PROMPT_TEMPLATE);

    store.setExternalPromptGlobal('ГЛОБАЛЬНЫЙ {{system}} {{user}}');
    expect(store.getExternalPromptTemplate('deepseek')).toBe('ГЛОБАЛЬНЫЙ {{system}} {{user}}');

    store.setExternalPromptForChat('deepseek', 'ЧАТ {{system}} {{user}}');
    expect(store.getExternalPromptTemplate('deepseek')).toBe('ЧАТ {{system}} {{user}}');
    // Другой чат остаётся на глобальном.
    expect(store.getExternalPromptTemplate('kimi')).toBe('ГЛОБАЛЬНЫЙ {{system}} {{user}}');

    store.resetExternalPromptForChat('deepseek');
    expect(store.getExternalPromptTemplate('deepseek')).toBe('ГЛОБАЛЬНЫЙ {{system}} {{user}}');
  });

  it('ignores invalid stored templates and falls back to the default', async () => {
    const { normalizeExternalPromptTemplates } = await import('../../stores/useSettingsStore');

    const normalized = normalizeExternalPromptTemplates({
      global: 'нет плейсхолдера',
      perChat: { kimi: 'тоже нет', deepseek: 'ок {{user}}' },
      perAgent: { writer: 'аг {{user}}', critic: 'нет токена' },
    });

    expect(normalized.global).toBe(DEFAULT_EXTERNAL_PROMPT_TEMPLATE);
    expect(normalized.perChat.kimi).toBeUndefined();
    expect(normalized.perChat.deepseek).toBe('ок {{user}}');
    expect(normalized.perAgent.writer).toBe('аг {{user}}');
    expect(normalized.perAgent.critic).toBeUndefined();
  });
});

describe('getExternalPromptTemplate resolution (per-agent → per-chat → global → default)', () => {
  it('ставит переопределение агента выше чата и глобального', async () => {
    const { useSettingsStore } = await import('../../stores/useSettingsStore');
    const store = useSettingsStore.getState();

    store.setExternalPromptGlobal('ГЛОБ {{user}}');
    store.setExternalPromptForChat('deepseek', 'ЧАТ {{user}}');
    store.setExternalPromptForAgent('entityExtractor', 'АГЕНТ {{user}}');

    // Агент важнее чата; незатронутые комбинации идут по обычной цепочке.
    expect(store.getExternalPromptTemplate('deepseek', 'entityExtractor')).toBe('АГЕНТ {{user}}');
    expect(store.getExternalPromptTemplate('kimi', 'entityExtractor')).toBe('АГЕНТ {{user}}');
    expect(store.getExternalPromptTemplate('deepseek', 'writer')).toBe('ЧАТ {{user}}');
    expect(store.getExternalPromptTemplate('kimi', 'writer')).toBe('ГЛОБ {{user}}');
    expect(store.getExternalPromptTemplate()).toBe('ГЛОБ {{user}}');

    store.resetExternalPromptForAgent('entityExtractor');
    expect(store.getExternalPromptTemplate('deepseek', 'entityExtractor')).toBe('ЧАТ {{user}}');
    store.resetExternalPromptForChat('deepseek');
    expect(store.getExternalPromptTemplate('deepseek', 'entityExtractor')).toBe('ГЛОБ {{user}}');
  });
});

describe('EXTERNAL_PROMPT_PRESETS', () => {
  it('содержит три валидных пресета с обязательным {{user}}', () => {
    expect(EXTERNAL_PROMPT_PRESETS.map(p => p.id)).toEqual(['compact', 'role', 'json']);
    for (const preset of EXTERNAL_PROMPT_PRESETS) {
      expect(validateExternalPromptTemplate(preset.template).ok).toBe(true);
      expect(preset.template).toContain('{{user}}');
      expect(findUnknownPlaceholders(preset.template)).toEqual([]);
    }
  });

  it('разворачивается теми же плейсхолдерами, что и обычный шаблон', () => {
    const role = EXTERNAL_PROMPT_PRESETS.find(p => p.id === 'role')!;
    const prompt = buildExternalPrompt('СИС', 'ЮЗЕР', {
      template: role.template,
      agentName: 'Writer',
      chatName: 'DeepSeek',
    });

    expect(prompt).toContain('«Writer»');
    expect(prompt).toContain('СИС');
    expect(prompt).toContain('ЮЗЕР');
  });
});

/**
 * Промпт проработки идеи в том виде, в каком его собирал мастер ДО шаблонов.
 *
 * Единственное отличие от исторического кода — финальный `dropEmptyLines`:
 * нынешняя сборка удаляет пустые строки целиком, в том числе внутри контракта
 * разделов, поэтому сравниваем текст, а не форматирование.
 */
function legacyBriefPrompt(
  title: string,
  genres: string,
  synopsis: string,
  tone: string,
  styleInstruction: string
): string {
  const lines: Array<string | null> = [
    'Ты — опытный литературный редактор и соавтор. Помоги проработать идею книги.',
    '',
    `Рабочее название: ${title || 'без названия'}`,
    `Жанр: ${genres}`,
    `Текущая идея: ${synopsis || 'пока не сформулирована'}`,
    tone ? `Тон и стиль: ${tone}` : '',
    styleInstruction,
    '',
    'Подумай над вопросами и предложи варианты:',
    '1. В чём главный конфликт и что стоит на кону для героя?',
    '2. Что в мире работает не так, как у нас: механизм, правило, необычное?',
    '3. Какие правила и запреты? Что будет при нарушении?',
    '4. Кто платит за механизм и чем: потеря, плата, расплата?',
    '5. Какая игра повторяется: игроки, ходы, условие выигрыша?',
    '6. Какая внутренняя арка у протагониста?',
    '7. Какой финал был бы наиболее сильным — как выбор с ценой?',
    '8. Какие 3–5 поворотных событий ведут к финалу?',
    '9. Какие сцены-крючки откроют каждую из первых глав?',
    '10. Какие ключевые персонажи и какова роль каждого?',
    '11. Какое место действия и сеттинг (ключевые локации)?',
    '',
    'Итоговый ответ дай на русском языке строго по формату ниже: приложение разбирает',
    'только эти метки и раскладывает содержимое по структуре книги автоматически.',
    '',
    buildBriefSectionContract(),
  ];

  // `filter(Boolean)` — как в историческом коде: пустые необязательные блоки
  // исчезают; `dropEmptyLines` снимает оставшиеся пустые строки промпта.
  return dropEmptyLines(lines.filter((line): line is string => Boolean(line)).join('\n'));
}

describe('buildBriefIdeaPrompt', () => {
  it('дефолтный шаблон даёт ожидаемый вывод мастера 1:1', () => {
    const context = {
      title: 'Ночной маяк',
      genre: 'Мистика, триллер',
      synopsis: 'Смотритель находит дневник.',
    };

    expect(buildBriefIdeaPrompt(context)).toBe(
      legacyBriefPrompt(
        context.title,
        context.genre,
        context.synopsis,
        '',
        ''
      )
    );
  });

  it('подставляет тон и стилевой синтез только когда они заданы', () => {
    const context = {
      title: 'Ночной маяк',
      genre: 'Мистика',
      synopsis: 'Идея.',
      tone: 'Тревожно',
      styleInstruction: 'Пиши короткими фразами.',
    };

    const prompt = buildBriefIdeaPrompt(context);
    expect(prompt).toBe(
      legacyBriefPrompt(
        context.title,
        context.genre,
        context.synopsis,
        context.tone,
        context.styleInstruction
      )
    );
    expect(prompt).toContain('Тон и стиль: Тревожно');
  });

  it('подставляет пустые значения заглушками', () => {
    const prompt = buildBriefIdeaPrompt({});
    expect(prompt).toContain('Рабочее название: без названия');
    expect(prompt).toContain('Жанр: не задан');
    expect(prompt).toContain('Текущая идея: пока не сформулирована');
  });

  it('кастомный шаблон полностью переопределяет вывод', () => {
    const prompt = buildBriefIdeaPrompt(
      { title: 'МАЯК', genre: 'Нуар' },
      'ИДЕЯ\n{{title}} / {{genre}}'
    );

    expect(prompt).toBe('ИДЕЯ\nМАЯК / Нуар');
  });

  it('пустой шаблон откатывается к дефолтному', () => {
    expect(buildBriefIdeaPrompt({ title: 'X' }, '   ')).toBe(
      buildBriefIdeaPrompt({ title: 'X' })
    );
  });
});

/** Промпт стиля в том виде, в каком его собирал мастер ДО шаблонов. */
describe('buildCustomStylePrompt (шаблон)', () => {
  it('дефолтный шаблон говорит о манере и не печатает пустые необязательные поля', () => {
    const context: CustomStylePromptContext = {
      name: 'Северный нуар',
      genres: ['Детектив', 'Нуар'],
    };

    const prompt = buildCustomStylePrompt(context);
    expect(prompt).toContain('Название манеры: Северный нуар');
    expect(prompt).toContain('Жанровые ориентиры: Детектив, Нуар');
    expect(prompt).not.toContain('Тон и пожелания');
    expect(prompt).not.toContain('На кого опираться');
  });

  it('дефолтный шаблон сохраняет JSON-контракт и запрещает выдавать текст за автора', () => {
    const context: CustomStylePromptContext = {
      name: 'Северный нуар',
      genres: ['Детектив'],
      tone: 'Холодная ирония',
      description: 'Кинг и Стругацкие, примерно поровну; короткая фраза',
      genreGuidance: 'Жанровое руководство.',
    };

    const prompt = buildCustomStylePrompt(context);
    expect(prompt).toContain('"antiPatterns"');
    // Имена авторов — ввод пользователя: шаблон требует опираться на манеру,
    // а не цитировать и не подписываться именем.
    expect(prompt).toContain('Кинг и Стругацкие, примерно поровну; короткая фраза');
    expect(prompt).toContain('не цитируй произведения');
    expect(prompt).toContain('не подписывай результат');
  });

  it('кастомный шаблон подставляет плейсхолдеры', () => {
    const prompt = buildCustomStylePrompt(
      { name: 'Нуар', genres: ['Детектив', 'Триллер'], tone: 'Мрачно' },
      'СТИЛЬ {{name}}\n{{genreList}}\n{{tone}}'
    );

    expect(prompt).toBe('СТИЛЬ Нуар\nЖанровые ориентиры: Детектив, Триллер\nТон и пожелания: Мрачно');
  });

  it('пустой шаблон откатывается к дефолтному', () => {
    const context: CustomStylePromptContext = { name: 'X' };
    expect(buildCustomStylePrompt(context, '')).toBe(buildCustomStylePrompt(context));
  });
});

describe('collapseEmptyLines / dropEmptyLines', () => {
  it('схлопывает подряд идущие пустые строки до одной и обрезает края', () => {
    expect(collapseEmptyLines('A\n\n\n\nB')).toBe('A\n\nB');
    expect(collapseEmptyLines('\n\nA\n\n\nB\n\n')).toBe('A\n\nB');
    expect(collapseEmptyLines('A\nB')).toBe('A\nB');
    expect(collapseEmptyLines('')).toBe('');
  });

  it('dropEmptyLines убирает пустые строки целиком', () => {
    expect(dropEmptyLines('A\n\nB\n \nC')).toBe('A\nB\nC');
    expect(dropEmptyLines('\nA\n')).toBe('A');
  });
});

describe('validatePromptTemplate и allow-list плейсхолдеров', () => {
  it('требует непустую строку и заданные обязательные токены', () => {
    expect(validatePromptTemplate('ok').ok).toBe(true);
    expect(validatePromptTemplate('   ').ok).toBe(false);
    expect(validatePromptTemplate(undefined).ok).toBe(false);

    const required = validatePromptTemplate('без токена', { required: ['{{title}}'] });
    expect(required.ok).toBe(false);
    expect(required.error).toContain('{{title}}');
  });

  it('findUnknownPlaceholders уважает явный allow-list', () => {
    expect(findUnknownPlaceholders('{{title}} {{user}}', ['{{title}}'])).toEqual(['{{user}}']);
    expect(findUnknownPlaceholders('{{title}}', ['{{title}}'])).toEqual([]);
    // Без allow-list работает список обёртки — токены брифа считаются незнакомыми.
    expect(findUnknownPlaceholders('{{title}}')).toEqual(['{{title}}']);
  });

  it('экспортирует плейсхолдеры брифа и стиля', () => {
    expect(BRIEF_IDEA_PROMPT_PLACEHOLDERS.map(p => p.token)).toContain('{{briefContract}}');
    expect(STYLE_PROMPT_PLACEHOLDERS.map(p => p.token)).toEqual([
      '{{name}}',
      '{{genreList}}',
      '{{genreGuidance}}',
      '{{tone}}',
      '{{description}}',
    ]);
    expect(
      findUnknownPlaceholders(
        DEFAULT_BRIEF_IDEA_PROMPT_TEMPLATE,
        BRIEF_IDEA_PROMPT_PLACEHOLDERS.map(p => p.token)
      )
    ).toEqual([]);
    expect(
      findUnknownPlaceholders(
        DEFAULT_CUSTOM_STYLE_PROMPT_TEMPLATE,
        STYLE_PROMPT_PLACEHOLDERS.map(p => p.token)
      )
    ).toEqual([]);
  });
});

describe('buildStylePresetsPrompt (режимы обогащения)', () => {
  const base = { count: 1, name: 'Сухой нуар', genres: ['Нуар'] };

  it('в режиме создания заголовок батча не упоминает цели', () => {
    const prompt = buildStylePresetsPrompt({
      ...base,
      existing: [{ name: 'Сухой нуар' }],
      task: 'create',
    });

    expect(prompt).not.toContain('Обогати существующие пресеты');
    expect(prompt).toBe(buildStylePresetsPrompt(base));
  });

  it('в режиме обогащения перечисляет цели с жанром и манерой', () => {
    const prompt = buildStylePresetsPrompt({
      ...base,
      existing: [{ name: 'Сухой нуар', genre: 'Нуар', summary: 'Холодная ирония' }],
      task: 'enrich',
    });

    expect(prompt).toContain('Обогати существующие пресеты');
    expect(prompt).toContain('- Сухой нуар (Нуар · Холодная ирония)');
  });

  it('в режиме «похожие» просит новые названия', () => {
    const prompt = buildStylePresetsPrompt({
      ...base,
      existing: [{ name: 'Сухой нуар' }],
      task: 'similar',
    });

    expect(prompt).toContain('Похожие по манере на эти пресеты');
    expect(prompt).toContain('- Сухой нуар');
  });
});
