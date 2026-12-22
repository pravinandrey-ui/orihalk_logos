import { create } from 'zustand';
import {
  readInterfaceComplexity,
  writeInterfaceComplexity,
  type InterfaceComplexity,
} from '../utils/interfaceMode';

interface InterfaceModeState {
  complexity: InterfaceComplexity;
  setComplexity: (complexity: InterfaceComplexity) => void;
}

/**
 * Сложность интерфейса — предпочтение устройства (не книги), поэтому живёт вне
 * книжного стора. Чтение из прямого localStorage: значение нужно уже на первом
 * рендере, до гидратации хранилища.
 */
export const useInterfaceModeStore = create<InterfaceModeState>(set => ({
  complexity: readInterfaceComplexity(),
  setComplexity: complexity => {
    writeInterfaceComplexity(complexity);
    set({ complexity });
  },
}));
