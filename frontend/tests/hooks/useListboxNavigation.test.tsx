import { describe, it, expect, vi } from 'vitest';
import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useListboxNavigation } from '@/hooks/useListboxNavigation';

function Picker({ items, onSelect, withClose = true }: { items: string[]; onSelect: (v: string) => void; withClose?: boolean }) {
  const [open, setOpen] = useState(true);
  const nav = useListboxNavigation({
    items,
    isOpen: open,
    onSelect,
    onOpen: () => setOpen(true),
    onClose: withClose ? () => setOpen(false) : undefined,
  });
  return (
    <div>
      <input aria-label="search" {...nav.inputProps} />
      {open && (
        <ul {...nav.listboxProps}>
          {items.map((item, i) => <li key={item} {...nav.getOptionProps(i)}>{item}</li>)}
        </ul>
      )}
    </div>
  );
}

const selected = () => screen.queryByRole('option', { selected: true })?.textContent;

describe('useListboxNavigation', () => {
  it('highlights the first option and moves with the arrow keys, wrapping at both ends', async () => {
    const user = userEvent.setup();
    render(<Picker items={['a', 'b', 'c']} onSelect={vi.fn()} />);
    await user.click(screen.getByLabelText('search'));
    expect(selected()).toBe('a');
    await user.keyboard('{ArrowDown}');
    expect(selected()).toBe('b');
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(selected()).toBe('a');
    await user.keyboard('{ArrowUp}');
    expect(selected()).toBe('c');
  });

  it('jumps to the ends with Home and End', async () => {
    const user = userEvent.setup();
    render(<Picker items={['a', 'b', 'c']} onSelect={vi.fn()} />);
    await user.click(screen.getByLabelText('search'));
    await user.keyboard('{End}');
    expect(selected()).toBe('c');
    await user.keyboard('{Home}');
    expect(selected()).toBe('a');
  });

  it('selects the highlighted option with Enter', async () => {
    const onSelect = vi.fn();
    const user = userEvent.setup();
    render(<Picker items={['a', 'b']} onSelect={onSelect} />);
    await user.click(screen.getByLabelText('search'));
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onSelect).toHaveBeenCalledWith('b');
  });

  it('selects nothing when there are no options', async () => {
    const onSelect = vi.fn();
    const user = userEvent.setup();
    render(<Picker items={[]} onSelect={onSelect} />);
    await user.click(screen.getByLabelText('search'));
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('closes on Escape and reopens on an arrow key', async () => {
    const user = userEvent.setup();
    render(<Picker items={['a', 'b']} onSelect={vi.fn()} />);
    await user.click(screen.getByLabelText('search'));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('listbox')).toBeInTheDocument();
  });

  it('leaves Escape to the surrounding UI when no close handler is given', async () => {
    const outer = vi.fn();
    const user = userEvent.setup();
    render(<div onKeyDown={outer}><Picker items={['a']} onSelect={vi.fn()} withClose={false} /></div>);
    await user.click(screen.getByLabelText('search'));
    await user.keyboard('{Escape}');
    expect(outer).toHaveBeenCalled();
    expect(screen.getByRole('listbox')).toBeInTheDocument();
  });

  it('exposes the combobox/listbox ARIA wiring and points at the active option', async () => {
    const user = userEvent.setup();
    render(<Picker items={['a', 'b']} onSelect={vi.fn()} />);
    const input = screen.getByRole('combobox');
    await user.click(input);
    expect(input).toHaveAttribute('aria-controls', screen.getByRole('listbox').id);
    expect(input).toHaveAttribute('aria-expanded', 'true');
    await user.keyboard('{ArrowDown}');
    expect(input).toHaveAttribute('aria-activedescendant', screen.getAllByRole('option')[1].id);
  });

  it('restarts the highlight at the top when the options change', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Picker items={['a', 'b', 'c']} onSelect={vi.fn()} />);
    await user.click(screen.getByLabelText('search'));
    await user.keyboard('{ArrowDown}');
    rerender(<Picker items={['x', 'y']} onSelect={vi.fn()} />);
    expect(selected()).toBe('x');
  });

  it('keeps the highlighted option in view', async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const user = userEvent.setup();
    render(<Picker items={['a', 'b']} onSelect={vi.fn()} />);
    await user.click(screen.getByLabelText('search'));
    await user.keyboard('{ArrowDown}');
    expect(scroll).toHaveBeenLastCalledWith({ block: 'nearest' });
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });
});
