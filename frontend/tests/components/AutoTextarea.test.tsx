import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AutoTextarea } from '@/components/ui/auto-textarea';

afterEach(() => vi.unstubAllGlobals());

describe('AutoTextarea', () => {
  it('never collapses to zero height while it is hidden (a folded section)', () => {
    render(<AutoTextarea aria-label="תשובה" value="תשובה נכונה" onChange={() => {}} />);
    // jsdom measures nothing, like a hidden element in the browser.
    expect(screen.getByLabelText('תשובה').style.height).not.toBe('0px');
  });

  it('measures itself once it is shown', () => {
    let notify: () => void = () => {};
    vi.stubGlobal('ResizeObserver', class {
      constructor(cb: () => void) { notify = cb; }
      observe() {}
      disconnect() {}
    });
    render(<AutoTextarea aria-label="תשובה" value="תשובה נכונה" onChange={() => {}} />);
    const box = screen.getByLabelText('תשובה');
    // The section unfolds: the box gets a width and its text a height.
    Object.defineProperty(box, 'clientWidth', { configurable: true, value: 300 });
    Object.defineProperty(box, 'scrollHeight', { configurable: true, value: 42 });
    notify();
    expect(box.style.height).toBe('42px');
  });
});
