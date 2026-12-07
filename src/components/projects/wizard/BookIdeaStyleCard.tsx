import React from 'react';
import { PenTool } from 'lucide-react';
import { Badge } from '../../ui/badge';
import { Checkbox } from '../../ui/checkbox';
import type { AuthorStyleProfile } from '../../../data/schemas';
import { GenreGroups, StyleOperatorTable } from '../../style/StyleOperatorTable';

export interface BookIdeaStyleCardProps {
  /** Профиль стиля v5 из того же ответа модели. */
  profile: AuthorStyleProfile;
  /** Включена ли группа «Стиль». */
  checked: boolean;
  onToggle: (next: boolean) => void;
}

/**
 * Компактное превью профиля стиля из ответа «Придумать с ИИ».
 *
 * Стиль приезжает тем же JSON, что и идея, поэтому автор сразу видит манеру, под
 * которую будет написана книга. Операторы — те же строки «метка → значение», что
 * в карточках Библиотеки (`StyleOperatorTable`): один вид «Синтаксис → … →
 * Тональность» во всём приложении, без второй вёрстки.
 *
 * «Применить стиль» — своя галочка: профиль сохраняется в Библиотеке как своя
 * манера и становится манерой книги в мастере, но идею от него отделяют.
 */
export const BookIdeaStyleCard: React.FC<BookIdeaStyleCardProps> = ({
  profile,
  checked,
  onToggle,
}) => (
  <div
    data-testid="book-idea-style"
    className="space-y-2 rounded-2xl border border-primary/20 bg-primary/5 p-3 dark:border-primary/25 dark:bg-primary/10"
  >
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="flex min-w-0 items-center gap-1.5">
        <PenTool className="h-3.5 w-3.5 shrink-0 text-primary" />
        <span className="truncate text-xs font-bold text-zinc-900 dark:text-zinc-50">
          {profile.name}
        </span>
        {/* Темп — признак без статуса: нейтральный бейдж, не акцент. */}
        <Badge variant="neutral" size="sm">
          {profile.style.tempo}
        </Badge>
      </span>
      <label className="flex cursor-pointer items-center gap-1.5 text-2xs font-medium text-zinc-700 dark:text-zinc-200">
        <Checkbox
          checked={checked}
          onCheckedChange={next => onToggle(next === true)}
          data-testid="book-idea-group-style"
          className="h-3.5 w-3.5 rounded"
        />
        Применить стиль
      </label>
    </div>

    <GenreGroups profile={profile} compact />

    {/* Плотность задаёт `compact`, кегли — токены `DetailField`: селекторный
        хак `[&>div]`/`[&_span]` больше не нужен. */}
    <StyleOperatorTable profile={profile} compact />

    <p className="text-2xs leading-snug text-muted-foreground">
      Манера сохранится в Библиотеке как своя — «{profile.name}» — и станет манерой книги.
    </p>
  </div>
);
