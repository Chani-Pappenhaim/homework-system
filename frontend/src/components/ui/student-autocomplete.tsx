import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { studentsApi, type StudentSearchResult } from '@/api/students.api';
import { Input } from '@/components/ui/input';
import { useListboxNavigation } from '@/hooks/useListboxNavigation';
import { cn } from '@/lib/utils';
import { LtrText } from '@/components/ui/ltr-text';

interface StudentAutocompleteProps {
  onSelect: (student: StudentSearchResult) => void;
  /** When set, a search with no results offers to create a new student from the typed text. */
  onNoMatch?: (query: string) => void;
  placeholder?: string;
}

/** Free-text search by name or email against the student directory, showing a dropdown of matches. */
export function StudentAutocomplete({ onSelect, onNoMatch, placeholder = 'חפשי לפי שם או אימייל' }: StudentAutocompleteProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const { data, isFetching } = useQuery({
    queryKey: ['students-search', query],
    queryFn: () => studentsApi.search(query),
    enabled: query.trim().length >= 2,
    staleTime: 30_000,
  });
  const results = useMemo(() => data?.data.data.students ?? [], [data]);

  type Entry = { kind: 'student'; student: StudentSearchResult } | { kind: 'create' };
  const searched = query.trim().length >= 2;
  const offerCreate = Boolean(onNoMatch) && searched && Boolean(data) && !isFetching && results.length === 0;
  const entries = useMemo<Entry[]>(
    () => (offerCreate ? [{ kind: 'create' }] : searched ? results.map((student) => ({ kind: 'student' as const, student })) : []),
    [offerCreate, searched, results],
  );

  const choose = (entry: Entry) => {
    if (entry.kind === 'student') onSelect(entry.student);
    else onNoMatch?.(query);
    setQuery('');
    setOpen(false);
  };
  const nav = useListboxNavigation({
    items: entries,
    isOpen: open,
    onSelect: choose,
    onOpen: () => setOpen(true),
    onClose: () => setOpen(false),
  });

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  const optionClass = (index: number) =>
    cn('block w-full px-3 py-2 text-right text-sm', nav.activeIndex === index ? 'bg-ground' : 'hover:bg-ground/60');

  return (
    <div ref={containerRef} className="relative flex-1">
      <Input
        placeholder={placeholder}
        value={query}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        autoComplete="off"
        {...nav.inputProps}
      />
      {open && entries.length > 0 && (
        <div
          {...nav.listboxProps}
          className="absolute z-40 mt-1 max-h-56 w-full overflow-y-auto rounded-input border border-rule bg-sheet shadow-soft"
        >
          {entries.map((entry, i) => entry.kind === 'student' ? (
            <div
              key={entry.student.id}
              {...nav.getOptionProps(i)}
              onClick={() => choose(entry)}
              className={cn(optionClass(i), 'cursor-pointer')}
            >
              <span className="font-medium text-ink">{entry.student.name}</span>
              <span className="text-ink/50"> · <LtrText>{entry.student.email}</LtrText></span>
              {entry.student.groupNames.length > 0 && (
                <span className="block text-xs text-ink/40">{entry.student.groupNames.join(', ')}</span>
              )}
            </div>
          ) : (
            <div
              key="create"
              {...nav.getOptionProps(i)}
              onClick={() => choose(entry)}
              className={cn(optionClass(i), 'cursor-pointer')}
            >
              <span className="text-ink/60">לא נמצאה תלמידה. </span>
              <span className="font-semibold text-clay">להוסיף תלמידה חדשה?</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
