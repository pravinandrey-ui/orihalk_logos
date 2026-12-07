import { describe, expect, it } from 'vitest';
import type { LucideIcon } from 'lucide-react';
import { ICON_SEMANTICS, ICON_SENSES } from '../semantics';
import { UI_GLYPHS } from '../uiGlyphs';
import { iconForStage } from '../../workspace/stageIcons';
import { CONTEXT_SECTION_ICONS } from '../../workspace/context/sectionIcons';
import { SERVICE_AGENT_ICONS } from '../../workspace/serviceAgentIcons';
import { AGENT_ICONS } from '../../agents-config/agentIcons';
import { TABS } from '../../layout/appHeaderTabsConstants';
import { CONTEXT_SECTION_IDS } from '../../../data/contextSections';
import { META_AGENT_IDS } from '../../../types/agent';
import { STAGE_ICON_OPTIONS } from '../../../types/pipeline';

/**
 * Страж реестра смыслов иконок.
 *
 * Правило одно: один смысл — один глиф. Если два смысла делят глиф, читатель
 * видит одну иконку у двух разных вещей и перестаёт ей доверять. Тест ловит это
 * до глаза: уникальность смыслов и отсутствие повторов в каждом реестре
 * (вкладки, разделы правой области, этапы, служебные агенты).
 */

/**
 * Смысл, которому принадлежит глиф, — по объединённой карте обоих слоёв
 * (`ICON_SENSES`): разделы и этапы берут глифы и из предметного, и из
 * утилитарного набора.
 */
function meaningOf(icon: LucideIcon): string | undefined {
  return Object.entries(ICON_SENSES).find(([, glyph]) => glyph === icon)?.[0];
}

function expectRegistry(entries: Array<[string, LucideIcon]>, label: string) {
  const seen = new Map<LucideIcon, { id: string; meaning: string }>();
  for (const [id, icon] of entries) {
    const meaning = meaningOf(icon);
    expect(meaning, `${label}.${id}: глиф вне реестра смыслов`).toBeDefined();
    const previous = seen.get(icon);
    if (previous) {
      expect(
        meaning,
        `${label}: ${previous.id} (${previous.meaning}) и ${id} (${meaning}) делят глиф`
      ).toBe(previous.meaning);
    }
    seen.set(icon, { id, meaning: meaning ?? '?' });
  }
}

describe('icon semantics', () => {
  it('каждый смысл — уникальный глиф', () => {
    const entries = Object.entries(ICON_SEMANTICS);
    const glyphs = entries.map(([, glyph]) => glyph);
    expect(new Set(glyphs).size, 'два смысла используют один глиф').toBe(glyphs.length);
  });

  it('в объединённой карте обоих слоёв глифы не повторяются', () => {
    // Утилитарный слой не может переиспользовать глиф предметного: иначе
    // «добавить» и «идеи» выглядели бы одинаково, и реестр превратился бы в
    // декорацию.
    const glyphs = Object.values(ICON_SENSES);
    expect(new Set(glyphs).size, 'слои делят глиф между разными смыслами').toBe(glyphs.length);
  });

  it('слои реестра не пересекаются по именам смыслов', () => {
    const meaning = new Set(Object.keys(ICON_SEMANTICS));
    for (const name of Object.keys(UI_GLYPHS)) {
      expect(meaning.has(name), `смысл «${name}» объявлен в обоих слоях`).toBe(false);
    }
  });

  it('вкладки делят глиф только внутри одного смысла', () => {
    expectRegistry(
      TABS.map(tab => [tab.id, tab.icon]),
      'TABS'
    );
  });

  it('разделы правой области делят глиф только внутри одного смысла', () => {
    expectRegistry(
      CONTEXT_SECTION_IDS.map(id => [id, CONTEXT_SECTION_ICONS[id]]),
      'CONTEXT_SECTION_ICONS'
    );
  });

  it('служебные агенты делят глиф только внутри одного смысла', () => {
    expectRegistry(
      META_AGENT_IDS.map(id => [id, SERVICE_AGENT_ICONS[id]]),
      'SERVICE_AGENT_ICONS'
    );
  });

  it('агенты делят глиф только внутри одного смысла', () => {
    // Команда и служебные — одна карта: «редактор» и «ревизор» делят «правку»
    // осознанно (это один смысл), а разные смыслы — никогда.
    expectRegistry(Object.entries(AGENT_ICONS), 'AGENT_ICONS');
  });

  it('stageIcons покрывает все значения PipelineStageIcon', () => {
    for (const icon of STAGE_ICON_OPTIONS) {
      expect(typeof iconForStage(icon), `нет иконки для «${icon}»`).toBe('object');
    }
    expectRegistry(
      STAGE_ICON_OPTIONS.map(icon => [icon, iconForStage(icon)]),
      'stageIcons'
    );
  });
});
