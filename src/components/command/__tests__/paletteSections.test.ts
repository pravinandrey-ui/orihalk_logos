import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TABS } from '../../layout/appHeaderTabsConstants';
import {
  buildActionItems,
  buildSectionItems,
  buildSettingsItems,
  type PaletteNavigationOptions,
} from '../paletteActions';

/**
 * Страж «палитра = шапка».
 *
 * Палитра команд когда-то держала свою копию разделов и молча отстала: в ней не
 * было «Настроек». Теперь единственный источник — `TABS` из
 * `layout/appHeaderTabsConstants.ts`, и потерять это можно только вместе с
 * импортом. Проверяем оба конца: исходник
 * (импорт есть, локального массива нет) и поведение (каждая вкладка шапки есть
 * в выдаче палитры ровно один раз).
 *
 * Второй контур — группы «Действия» и «Настройки и сервис»: у каждой строки
 * уникальный `id` (одно действие — один вход), а тумблеры темы и режима
 * редактора называют текущее состояние.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

const read = (relPath: string) => readFileSync(resolve(ROOT, relPath), 'utf8');

const navigation = (): PaletteNavigationOptions => ({
  activeTab: 'workspace',
  mode: 'expert',
  onSelectTab: () => {},
  onOpenApiSettings: () => {},
  onOpenApiStats: () => {},
  onOpenTransfer: () => {},
  onToggleZen: () => {},
  zenMode: false,
  hasKey: true,
  hasBook: true,
  onOpenNewBook: () => {},
  onCreateChapter: () => {},
  onForgetKeys: () => {},
  theme: 'light',
  onToggleTheme: () => {},
  editorMode: 'rich',
  onToggleEditorMode: () => {},
});

describe('разделы палитры берутся из шапки', () => {
  it('черпает разделы из TABS, а не из своей копии', () => {
    const source = read('components/command/paletteActions.ts');
    expect(source).toMatch(/from '\.\.\/layout\/appHeaderTabsConstants'/);
    expect(source).toMatch(/\bTABS\b/);
    expect(read('components/command/useCommandPaletteItems.ts')).not.toMatch(/const SECTIONS/);
  });

  it('каждая вкладка шапки представлена в палитре ровно один раз', () => {
    const sections = buildSectionItems(navigation());
    for (const tab of TABS) {
      const matches = sections.filter(item => item.id === `section:${tab.id}`);
      expect(matches, `раздел «${tab.label}» потерян в палитре`).toHaveLength(1);
      expect(matches[0].label).toBe(tab.label);
    }
  });

  it('текущий раздел помечен, остальные ведут переход', () => {
    const sections = buildSectionItems({ ...navigation(), activeTab: 'settings' });
    const current = sections.find(item => item.id === 'section:settings');
    expect(current?.detail).toBe('Текущий раздел');
    expect(sections.find(item => item.id === 'section:workspace')?.detail).toBe(
      'перейти в раздел'
    );
  });

  it('под-вкладки «Деталей» открываются командой, а не переключением раздела', () => {
    const ids = buildSectionItems(navigation()).map(item => item.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'section:details:pipelines',
        'section:details:agents',
        'section:details:library',
        'section:details:external',
      ])
    );
  });
});

describe('простой режим интерфейса', () => {
  it('не предлагает скрытые разделы и под-вкладки «Деталей»', () => {
    const sections = buildSectionItems({ ...navigation(), mode: 'simple' });
    const ids = sections.map(item => item.id);

    expect(ids).not.toContain('section:analytics');
    expect(ids).not.toContain('section:details');
    expect(ids.some(id => id.startsWith('section:details:'))).toBe(false);
    // Остальные разделы на месте — простой режим ничего не «отключает».
    expect(ids).toEqual(
      expect.arrayContaining(['section:workspace', 'section:bible', 'section:projects', 'section:settings'])
    );
  });

  it('не предлагает статистику расходов', () => {
    const simple = buildSettingsItems({ ...navigation(), mode: 'simple' });
    const expert = buildSettingsItems({ ...navigation(), mode: 'expert' });

    expect(simple.some(item => item.id === 'settings:stats')).toBe(false);
    expect(expert.some(item => item.id === 'settings:stats')).toBe(true);
    // Ключи, журнал ошибок и версия — не тонкости, они остаются.
    expect(simple.map(item => item.id)).toEqual(
      expect.arrayContaining(['settings:api', 'settings:errors', 'settings:version'])
    );
  });
});

describe('группы действий и настроек', () => {
  const all = () => [...buildActionItems(navigation()), ...buildSettingsItems(navigation())];

  it('ид строк уникальны: одно действие — один вход', () => {
    const ids = all().map(item => item.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('у недоступной строки причина лежит в detail', () => {
    const items = all();
    const options = { ...navigation(), hasBook: false, hasKey: false };
    const withoutBook = [...buildActionItems(options), ...buildSettingsItems(options)];

    const createChapter = withoutBook.find(item => item.id === 'action:new-chapter');
    expect(createChapter?.disabled).toBe(true);
    expect(createChapter?.detail).toBe('Нет открытой книги');

    const forgetKeys = withoutBook.find(item => item.id === 'settings:forget-keys');
    expect(forgetKeys?.disabled).toBe(true);
    expect(forgetKeys?.detail).toBe('Нет сохранённого ключа');

    // При открытой книге и ключе те же строки доступны.
    expect(items.find(item => item.id === 'action:new-chapter')?.disabled).toBeFalsy();
    expect(items.find(item => item.id === 'settings:forget-keys')?.disabled).toBeFalsy();
  });

  it('тумблеры называют текущее состояние и переключают его', () => {
    const dark = buildSettingsItems({ ...navigation(), theme: 'dark', editorMode: 'markup' });
    expect(dark.find(item => item.id === 'settings:theme')?.label).toBe('Тема: тёмная');
    expect(dark.find(item => item.id === 'settings:editor-mode')?.label).toBe(
      'Режим редактора: разметка'
    );

    const light = buildSettingsItems({ ...navigation(), theme: 'light', editorMode: 'rich' });
    expect(light.find(item => item.id === 'settings:theme')?.label).toBe('Тема: светлая');
    expect(light.find(item => item.id === 'settings:editor-mode')?.label).toBe(
      'Режим редактора: стили'
    );
  });

  it('«Версия приложения» и «Журнал ошибок» адресуют секции «Настроек»', () => {
    const items = buildSettingsItems(navigation());
    expect(items.find(item => item.id === 'settings:errors')?.label).toBe('Журнал ошибок');
    expect(items.find(item => item.id === 'settings:version')?.detail).toContain('v');
  });
});

describe('карточки настроек из реестра', () => {
  it('палитра ведёт к карточке, а не только к странице', () => {
    const items = buildSettingsItems(navigation());
    const mirror = items.find(item => item.id === 'setting:mirror');
    expect(mirror?.label).toBe('Зеркало рукописи');
    // Раздел — из реестра, а не из карты в палитре: вторая карта разошлась бы.
    expect(mirror?.detail).toBe('Настройки → Сохранение и копии');
  });

  it('тонкая настройка остаётся тонкой и в палитре', () => {
    const simple = buildSettingsItems({ ...navigation(), mode: 'simple' });
    const expert = buildSettingsItems(navigation());

    expect(simple.some(item => item.id === 'setting:model-debug')).toBe(false);
    expect(expert.some(item => item.id === 'setting:model-debug')).toBe(true);
  });

  it('не дублирует строки сервисных входов: у настройки одно имя', () => {
    const labels = buildSettingsItems(navigation()).map(item => item.label);
    expect(new Set(labels).size).toBe(labels.length);
  });
});
