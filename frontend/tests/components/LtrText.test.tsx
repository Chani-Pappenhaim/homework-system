import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { LtrText } from '@/components/ui/ltr-text';

describe('LtrText', () => {
  it('isolates left-to-right data from the surrounding Hebrew text', () => {
    render(<p dir="rtl">אימייל: <LtrText>123@example.com</LtrText></p>);
    const el = screen.getByText('123@example.com');
    expect(el.tagName).toBe('BDI');
    expect(el).toHaveAttribute('dir', 'ltr');
  });
});
