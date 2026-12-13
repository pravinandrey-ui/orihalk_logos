import { useEffect, useRef } from 'react';
import { useBookStore } from '../stores/useBookStore';

/**
 * Стартовый пример книги — ровно один раз за монтирование приложения.
 *
 * Зачем отдельным хуком: `pages/Index.tsx` держит только раскладку, а наполнение
 * демо-книги — это данные (герои, локации, артефакт, сюжетная линия) и оно
 * заметно длиннее любого обработчика. Бюджет страницы — 400 строк.
 *
 * Защёлка в ref нужна из-за честных зависимостей эффекта: без неё наполнение
 * повторялось бы на каждый апдейт книги.
 *
 * Книга **не открывается** автоматически: место работы восстанавливает сессия
 * вкладки (`pages/useWorkspaceSession.ts`), а новый запуск приложения начинается
 * со списка книг — открывать за автора первую книгу значит отменять его выбор.
 */
export const useSampleBookSeed = (): void => {
  const bookList = useBookStore(state => state.bookList);
  const createNewBook = useBookStore(state => state.createNewBook);
  const addCharacter = useBookStore(state => state.addCharacter);
  const addLocation = useBookStore(state => state.addLocation);
  const addItem = useBookStore(state => state.addItem);
  const addPlotLine = useBookStore(state => state.addPlotLine);

  const didSeedSampleBookRef = useRef(false);

  useEffect(() => {
    if (didSeedSampleBookRef.current) return;
    didSeedSampleBookRef.current = true;

    if (bookList.length === 0) {
      createNewBook(
        'Хроники туманного маяка',
        'Мистический детектив / Городское фэнтези',
        'Бывший следователь архива тайных дел Виктор Вайс прибывает в отрезанный штормом прибрежный городок Блэкпорт, чтобы расследовать внезапное исчезновение смотрителя древнего маяка, чей свет не должен гаснуть никогда.'
      );

      setTimeout(() => {
        addCharacter({
          name: 'Виктор Вайс',
          description: 'Хмурый и наблюдательный следователь в отставке с обостренным чутьем на ложь.',
          status: 'active',
          location: 'Гостиница "Морской ворон"',
          inventory: ['Серебряный карманный хронометр', 'Записная книжка в кожаном переплете'],
          goals: 'Найти смотрителя и раскрыть тайну погасшего маяка',
          fears: 'Повторение трагедии в столичном архиве',
        });

        addCharacter({
          name: 'Морган Кроу',
          description: 'Загадочный смотритель маяка, знавший истинное предназначение линзы Френеля.',
          status: 'lost',
          location: 'Неизвестно',
          goals: 'Защитить город от прилива теневых тварей',
        });

        addLocation({
          name: 'Черный маяк',
          description: 'Монолитная башня из темного гранита на отвесной скале на краю рифов.',
          status: 'active',
        });

        addItem({
          name: 'Астральный фосфорный компас',
          description: 'Артефакт, стрелка которого указывает не на север, а на источник магического возмущения.',
          status: 'active',
        });

        addPlotLine({
          name: 'Исчезновение Моргана Кроу',
          description: 'Поиск следов смотрителя в заброшенных катакомбах под маяком.',
          status: 'in_progress',
        });
      }, 50);
    }
  }, [bookList, createNewBook, addCharacter, addLocation, addItem, addPlotLine]);
};
