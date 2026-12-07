import React from 'react';
import { BookOpen, Feather, Layers, Plus } from 'lucide-react';
import type { BookKind } from '../../types/book';
import { Button } from '../ui/button';

/**
 * Пустой сегмент списка проектов: у каждого типа произведения свой текст и CTA.
 *
 * «Все» не бывает пустым по смыслу — показываем книжный вариант, чтобы кнопка
 * вела в тот же мастер, что и раньше.
 */
export const ProjectsEmptyState: React.FC<{
  kind: BookKind | 'all';
  onCreate: (kind: BookKind) => void;
}> = ({ kind, onCreate }) => {
  const emptyKind: BookKind = kind === 'all' ? 'book' : kind;
  const isStory = emptyKind === 'story';
  const isCollection = emptyKind === 'collection';
  const copy = isStory
    ? {
        title: 'Рассказов пока нет',
        text: 'Рассказ — короткая форма: одна идея, один конфликт, несколько сцен. Идеально для быстрой пробы стиля.',
        cta: 'Создать рассказ',
        icon: <Feather className="w-8 h-8" />,
      }
    : isCollection
      ? {
          title: 'Сборников пока нет',
          text: 'Сборник — рассказы под одной обложкой: у каждого свой сюжет и своя развязка, общая у них только рамка.',
          cta: 'Начать сборник',
          icon: <Layers className="w-8 h-8" />,
        }
      : {
          title: 'Книг пока нет',
          text: 'Создайте книгу: задайте жанр и синопсис, а ИИ-агенты помогут разработать Библию мира, структуру глав и текст.',
          cta: 'Создать книгу',
          icon: <BookOpen className="w-8 h-8" />,
        };

  return (
  <div className="p-16 text-center bg-zinc-50 rounded-2xl bg-zinc-50/50 dark:bg-zinc-900/50">
      <div className="w-16 h-16 rounded-2xl bg-primary/10 dark:bg-primary/15 text-primary flex items-center justify-center mx-auto mb-4">
        {copy.icon}
      </div>
      <h3 className="text-lg font-bold text-zinc-800 dark:text-zinc-200 mb-1">{copy.title}</h3>
      <p className="text-xs text-muted-foreground max-w-md mx-auto mb-6">{copy.text}</p>
      <Button onClick={() => onCreate(emptyKind)} className="gap-2 px-6">
        <Plus className="w-4 h-4" /> {copy.cta}
      </Button>
    </div>
  );
};
