import { useMemo } from 'react';
import { useBookStore } from '../stores/useBookStore';
import { useSettingsStore } from '../stores/useSettingsStore';
import { useInterfaceModeStore } from '../stores/useInterfaceModeStore';
import { PROVIDER_ORDER } from '../data/providers';
import { isAssistantBook, resolveRunStages } from '../utils/pipelineResolve';
import {
  resolveInterfaceVisibility,
  type InterfaceVisibility,
} from '../utils/interfaceMode';

/**
 * Живой режим интерфейса: сложность + подключён ли ИИ для открытой книги.
 *
 * ИИ считается доступным, если настроен ключ текстового провайдера или у книги
 * включены ИИ-этапы помимо ручного «Мира» (например, «Мне помогает ИИ» /
 * «ИИ пишет»). В «Лёгком» ИИ-разделы скрыты всегда.
 */
export function useInterfaceMode(): InterfaceVisibility & {
  setComplexity: (value: InterfaceVisibility['complexity']) => void;
} {
  const complexity = useInterfaceModeStore(state => state.complexity);
  const setComplexity = useInterfaceModeStore(state => state.setComplexity);
  const hasAnyKey = useSettingsStore(state =>
    PROVIDER_ORDER.some(provider => {
      if (provider === 'local') {
        return state.settings.local.model.trim().length > 0;
      }
      return state.settings[provider].apiKey.trim().length > 0;
    })
  );
  const currentBook = useBookStore(state => state.currentBook);

  const bookUsesAi = useMemo(() => {
    // Без открытой книги (например, в мастере новой книги) ИИ-возможности не
    // прячем: автор может явно выбрать помощников или подключить ключ.
    if (!currentBook) return true;
    if (!isAssistantBook(currentBook)) return true;
    return resolveRunStages(currentBook).some(stage => stage.kind !== 'world');
  }, [currentBook]);

  const visibility = useMemo(
    () => resolveInterfaceVisibility({ complexity, hasAnyKey, bookUsesAi }),
    [complexity, hasAnyKey, bookUsesAi]
  );
  return { ...visibility, setComplexity };
}
