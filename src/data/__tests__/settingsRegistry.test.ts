import { describe, expect, it } from 'vitest';
import { SETTINGS_ENTRIES, SETTINGS_SECTIONS, findSettingsEntry } from '../settingsRegistry';
import { COMMAND_KINDS } from '../../utils/commandBus';

/**
 * Реестр настроек — единственный источник навигатора, поиска и палитры команд.
 *
 * Здесь держится то, что иначе расходится молча: уникальность id (по нему
 * строятся якоря и находится карточка), существование раздела у каждой записи и
 * обещание подписи — «Статистика токенов» ведёт в статистику, а не в карточку
 * ключей, и не обещает денег, которых в приложении нет с 0.5.13.
 */
describe('реестр настроек', () => {
  it('id записей уникальны', () => {
    const ids = SETTINGS_ENTRIES.map(entry => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('каждая запись принадлежит существующему разделу', () => {
    const sections = new Set(SETTINGS_SECTIONS.map(section => section.id));
    const orphan = SETTINGS_ENTRIES.filter(entry => !sections.has(entry.section)).map(
      entry => entry.id
    );
    expect(orphan).toEqual([]);
  });

  it('«Статистика токенов» открывает статистику, а не ключи', () => {
    const entry = findSettingsEntry('api-stats');
    expect(entry).toBeDefined();
    expect(entry!.route).toEqual({ kind: 'command', command: { type: 'open-api-stats' } });
    // Команда зарегистрирована в шине — иначе маршрут вёл бы в пустоту.
    expect(Object.keys(COMMAND_KINDS)).toContain('open-api-stats');
  });

  it('«Статистика токенов» не обещает денег', () => {
    const entry = findSettingsEntry('api-stats')!;
    const text = [entry.title, entry.description, ...entry.keywords].join(' ').toLowerCase();
    expect(text).not.toContain('стоимость');
    expect(text).not.toContain('цена');
    expect(text).not.toContain('деньг');
    expect(entry.description).toContain('экономия');
  });

  it('«Локальные модели» открывают нативную панель, а не ключи API', () => {
    const entry = findSettingsEntry('local-models');
    expect(entry).toBeDefined();
    expect(entry!.section).toBe('service');
    expect(entry!.route).toEqual({ kind: 'command', command: { type: 'open-local-models' } });
    expect(Object.keys(COMMAND_KINDS)).toContain('open-local-models');
  });

  it('маршруты-команды ссылаются на известный вид команды', () => {
    const unknown = SETTINGS_ENTRIES.filter(
      entry => entry.route.kind === 'command' && !(entry.route.command.type in COMMAND_KINDS)
    ).map(entry => entry.id);
    expect(unknown).toEqual([]);
  });
});
