import React from 'react';
import { BookOpen, BookText, Feather, FileText, Layers, Plus, Repeat } from 'lucide-react';
import type { BookForm } from '../../types/book';
import { Button } from '../ui/button';

/** Верхние фильтры библиотеки: авторская форма произведения или цикл. */
export type LibraryFilter = BookForm | 'cycle' | 'all';

/**
 * Пустой сегмент списка проектов: у каждой авторской формы свой текст и CTA.
 * «Цикл» — не отдельная форма, а несколько книг с общей историей: пустое
 * состояние объясняет, как его собрать, и ведёт в обычное создание книги.
 */
export const ProjectsEmptyState: React.FC<{
  filter: LibraryFilter;
  onCreate: (form: BookForm) => void;
}> = ({ filter, onCreate }) => {
  const copy =
    filter === 'cycle'
      ? {
          title: 'Циклов пока нет',
          text: 'Цикл — несколько книг с общей историей и героями. Создайте первую книгу, откройте её меню «…» и выберите «Превратить в серию…».',
          cta: 'Создать книгу',
          form: 'novel' as BookForm,
          icon: <Repeat className="w-8 h-8" />,
        }
      : filter === 'novel'
        ? {
            title: 'Романов пока нет',
            text: 'Роман — большая история с арками и развитием героев. Начните с названия и идеи, остальное можно настроить позже.',
            cta: 'Создать роман',
            form: 'novel' as BookForm,
            icon: <BookOpen className="w-8 h-8" />,
          }
        : filter === 'novella'
          ? {
              title: 'Повестей пока нет',
              text: 'Повесть — средняя форма: одна история и несколько глав, без эпической шири романа.',
              cta: 'Создать повесть',
              form: 'novella' as BookForm,
              icon: <BookText className="w-8 h-8" />,
            }
          : filter === 'story'
            ? {
                title: 'Рассказов пока нет',
                text: 'Рассказ — короткая форма: одна идея, один конфликт, несколько сцен. Идеально для быстрой пробы стиля.',
                cta: 'Создать рассказ',
                form: 'story' as BookForm,
                icon: <Feather className="w-8 h-8" />,
              }
            : filter === 'collection'
              ? {
                  title: 'Сборников пока нет',
                  text: 'Сборник — рассказы под одной обложкой: у каждого свой сюжет и своя развязка, общая у них только рамка.',
                  cta: 'Начать сборник',
                  form: 'collection' as BookForm,
                  icon: <Layers className="w-8 h-8" />,
                }
              : filter === 'other'
                ? {
                    title: 'Произведений другой формы пока нет',
                    text: 'Здесь живут эссе, пьесы и необычные форматы, которым тесно в романе или рассказе.',
                    cta: 'Создать произведение',
                    form: 'other' as BookForm,
                    icon: <FileText className="w-8 h-8" />,
                  }
                : {
                    title: 'Книг пока нет',
                    text: 'Создайте книгу: задайте жанр и синопсис, а ИИ-агенты помогут разработать Библию мира, структуру глав и текст.',
                    cta: 'Создать книгу',
                    form: 'novel' as BookForm,
                    icon: <BookOpen className="w-8 h-8" />,
                  };

  return (
    <div className="p-16 text-center bg-zinc-50 rounded-2xl bg-zinc-50/50 dark:bg-zinc-900/50">
      <div className="w-16 h-16 rounded-2xl bg-primary/10 dark:bg-primary/15 text-primary flex items-center justify-center mx-auto mb-4">
        {copy.icon}
      </div>
      <h3 className="text-lg font-bold text-zinc-800 dark:text-zinc-200 mb-1">{copy.title}</h3>
      <p className="text-xs text-muted-foreground max-w-md mx-auto mb-6">{copy.text}</p>
      <Button onClick={() => onCreate(copy.form)} className="gap-2 px-6">
        <Plus className="w-4 h-4" /> {copy.cta}
      </Button>
    </div>
  );
};
