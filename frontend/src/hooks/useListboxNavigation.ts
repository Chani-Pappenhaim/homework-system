import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';

interface UseListboxNavigationOptions<T> {
  /** The options currently offered, in display order. */
  items: readonly T[];
  /** Whether the list is showing; arrow keys reopen it when it is not. */
  isOpen: boolean;
  /** Called with the highlighted option when Enter is pressed (or an option is chosen). */
  onSelect: (item: T) => void;
  /** Asks to show the list (arrow key pressed while it is hidden). */
  onOpen?: () => void;
  /** Asks to hide the list (Escape). When omitted, Escape is left to the surrounding UI, e.g. a dialog. */
  onClose?: () => void;
}

/**
 * Keyboard behavior and ARIA wiring for a search box that drives a list of
 * options (the WAI-ARIA combobox + listbox pattern): Up/Down/Home/End move the
 * highlight, Enter picks it, Escape closes the list. The highlighted option is
 * kept scrolled into view and the highlight restarts on the first option
 * whenever the options change.
 */
export function useListboxNavigation<T>({ items, isOpen, onSelect, onOpen, onClose }: UseListboxNavigationOptions<T>) {
  const baseId = useId();
  const listboxId = `${baseId}-listbox`;
  const optionId = (index: number) => `${baseId}-option-${index}`;
  const [activeIndex, setActiveIndex] = useState(0);
  const itemsRef = useRef(items);

  // Restart at the top only when the options really change, not on every render.
  useEffect(() => {
    const prev = itemsRef.current;
    itemsRef.current = items;
    if (prev.length !== items.length || prev.some((item, i) => item !== items[i])) setActiveIndex(0);
  }, [items]);

  const activeId = isOpen && items.length > 0 ? optionId(Math.min(activeIndex, items.length - 1)) : undefined;

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView?.({ block: 'nearest' });
  }, [activeId]);

  const onKeyDown = useCallback((e: KeyboardEvent<HTMLElement>) => {
    const last = items.length - 1;
    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        if (!isOpen) { onOpen?.(); e.preventDefault(); return; }
        if (items.length === 0) return;
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        setActiveIndex((i) => (Math.min(i, last) + step + items.length) % items.length);
        return;
      }
      case 'Home':
      case 'End':
        if (!isOpen || items.length === 0) return;
        e.preventDefault();
        setActiveIndex(e.key === 'Home' ? 0 : last);
        return;
      case 'Enter':
        if (!isOpen || items.length === 0) return;
        e.preventDefault();
        onSelect(items[Math.min(activeIndex, last)]);
        return;
      case 'Escape':
        if (isOpen && onClose) {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
        return;
    }
  }, [items, isOpen, activeIndex, onSelect, onOpen, onClose]);

  /** Spread on the text input that drives the list. */
  const inputProps = {
    role: 'combobox' as const,
    'aria-expanded': isOpen && items.length > 0,
    'aria-controls': listboxId,
    'aria-autocomplete': 'list' as const,
    'aria-activedescendant': activeId,
    onKeyDown,
  };

  /** Spread on the element that wraps the options. */
  const listboxProps = { id: listboxId, role: 'listbox' as const };

  /** Spread on each option; `index` is its position in `items`. */
  const getOptionProps = (index: number) => ({
    id: optionId(index),
    role: 'option' as const,
    'aria-selected': index === Math.min(activeIndex, items.length - 1),
    onMouseMove: () => { if (index !== activeIndex) setActiveIndex(index); },
  });

  return { activeIndex: Math.min(activeIndex, Math.max(items.length - 1, 0)), inputProps, listboxProps, getOptionProps };
}
