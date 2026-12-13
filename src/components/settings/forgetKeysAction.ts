import { useSettingsStore } from '../../stores/useSettingsStore';
import { askConfirm } from '../../utils/confirmAction';

/**
 * «Забыть ключи API» — одно действие, один вход.
 *
 * Текст подтверждения и `danger: true` живут здесь, а не в кнопке настроек:
 * иначе вход из палитры команд и вход из «Настроек» разъехались бы в подписях
 * (и в том, какой из них спрашивает подтверждение). Кто вызывает — тот просто
 * ждёт `true`, если ключи действительно стёрты.
 */
export async function confirmForgetKeys(): Promise<boolean> {
  const confirmed = await askConfirm({
    title: 'Удалить сохранённые API-ключи с этого устройства?',
    description: 'Ключи исчезнут из локального хранилища — их нужно будет ввести заново.',
    confirmLabel: 'Забыть ключи',
    danger: true,
  });
  if (!confirmed) return false;
  useSettingsStore.getState().forgetKeys();
  return true;
}
