import { useCallback, type Dispatch, type SetStateAction } from 'react';
import type { BookKind, ChapterWordRange, TargetAudience } from '../../../types/book';
import type { AuthorStyleProfile } from '../../../data/schemas';
import type { CreativeBrief } from '../../../types/creativeBrief';
import type { BookIdeaApplyGroups, BookIdeaValue } from '../../../utils/bookIdea';
import type { MannerValue } from '../../style/useMannerSelection';

/** Сеттеры мастера, которые заполняет идея из «Придумать с ИИ». */
interface BookIdeaApplyTargets {
  setTitle: Dispatch<SetStateAction<string>>;
  setKind: Dispatch<SetStateAction<BookKind>>;
  setSynopsis: Dispatch<SetStateAction<string>>;
  setAudience: Dispatch<SetStateAction<TargetAudience>>;
  setStyleValue: Dispatch<SetStateAction<MannerValue>>;
  setTargetChapterCount: Dispatch<SetStateAction<number>>;
  setChapterWordRange: Dispatch<SetStateAction<ChapterWordRange>>;
  setStep: Dispatch<SetStateAction<number>>;
  /** Замысел из идеи: сырой текст разбора и разобранные разделы. */
  setBriefRaw: Dispatch<SetStateAction<string>>;
  setCreativeBrief: Dispatch<SetStateAction<CreativeBrief | null>>;
  /** Замысел пришёл из «Придумать с ИИ» — шаг «Запуск» покажет его свёрнутым. */
  setBriefFromIdea: Dispatch<SetStateAction<boolean>>;
  /**
   * Сохранить профиль стиля из идеи: «свой автор» в Библиотеке и сразу в
   * комбинации стиля книги. Реализация знает про каталог и композер — мастер
   * передаёт её из `SetupWizard`.
   */
  applyStyle: (profile: AuthorStyleProfile) => void;
}

/**
 * Заполнение мастера идеей из диалога «Придумать с ИИ».
 *
 * Пишутся только отмеченные группы: «Идея» (название, тип, логлайн, жанры, тон),
 * «Аудитория» (возраст, контент-предупреждения) и «Объём» (число глав, объём
 * главы). Провайдеры, пайплайн и манера книги не трогаются — это личные
 * настройки, а не идея. После заполнения мастер открывает первый шаг: автор
 * проверяет поля глазами, а не верит тосту.
 */
export function useBookIdeaApply(targets: BookIdeaApplyTargets) {
  const {
    setTitle,
    setKind,
    setSynopsis,
    setAudience,
    setStyleValue,
    setTargetChapterCount,
    setChapterWordRange,
    setStep,
    setBriefRaw,
    setCreativeBrief,
    setBriefFromIdea,
    applyStyle,
  } = targets;

  return useCallback(
    (value: BookIdeaValue, groups: BookIdeaApplyGroups) => {
      if (groups.idea) {
        setTitle(value.title);
        setKind(value.kind);
        // Поле мастера — «логлайн»: короткая формулировка важнее синопсиса.
        setSynopsis(value.logline || value.synopsis);
        setStyleValue(prev => ({
          ...prev,
          selectedGenres: value.genres,
          customToneInstructions: value.tone,
        }));
      }
      if (groups.audience) {
        setAudience(prev => ({
          ...prev,
          age: value.age,
          contentWarnings: value.contentWarnings,
        }));
      }
      if (groups.volume) {
        setTargetChapterCount(value.chapterCount);
        setChapterWordRange(value.chapterWordRange);
      }
      if (groups.style && value.style) {
        // Имя профиля — название книги, даже если модель назвала стиль иначе.
        applyStyle({ ...value.style, name: value.title || value.style.name });
      }
      if (groups.brief && value.brief) {
        // Замысел из идеи — тот же разбор, что приходит из чата: сырой текст
        // собирается метками разделов, поэтому карточка брифа в книге покажет
        // его без второй ветки разбора.
        setBriefRaw(value.brief.raw ?? '');
        setCreativeBrief(value.brief);
        setBriefFromIdea(true);
      }
      setStep(0);
    },
    [
      setTitle,
      setKind,
      setSynopsis,
      setAudience,
      setStyleValue,
      setTargetChapterCount,
      setChapterWordRange,
      setStep,
      setBriefRaw,
      setCreativeBrief,
      setBriefFromIdea,
      applyStyle,
    ]
  );
}
