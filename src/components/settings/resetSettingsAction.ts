import { useSettingsStore } from '../../stores/useSettingsStore';
import { askConfirm } from '../../utils/confirmAction';
import { showSuccess } from '../../utils/toast';

/**
 * «Сбросить настройки» — одно действие, один вход.
 *
 * Настройки возвращаются к умолчаниям первого запуска, сохранённые ключи API
 * удаляются с устройства. Книги, главы и Библия не перечисляются и не
 * затрагиваются: удаление проекта — отдельное действие с отдельным
 * подтверждением. Подтверждение спрашивается всегда, текст живёт здесь, чтобы
 * кнопка и будущий вход из палитры команд говорили одно и то же.
 */
export async function confirmResetSettings(): Promise<boolean> {
  const confirmed = await askConfirm({
    title: 'Сбросить настройки приложения?',
    description:
      'Параметры вернутся к значениям по умолчанию, сохранённые ключи API будут удалены с этого устройства. Книги, главы, Библия и история версий останутся на месте.',
    confirmLabel: 'Сбросить настройки',
    danger: true,
  });
  if (!confirmed) return false;
  useSettingsStore.getState().resetSettings();
  showSuccess('Настройки сброшены. Книги и рукописи не тронуты.');
  return true;
}
