import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Input } from '@/components/ui/input';

describe('Input', () => {
  it('renders a label associated with the input', () => {
    // Regression: the label used to be plain markup with no htmlFor, so it was
    // findable by text but never actually tied to the field.
    render(<Input label="Email" />);
    expect(screen.getByLabelText('Email')).toBeInstanceOf(HTMLInputElement);
  });

  it('gives each input a distinct id so labels do not collide', () => {
    render(
      <>
        <Input label="First" />
        <Input label="Second" />
      </>
    );
    expect(screen.getByLabelText('First')).not.toBe(screen.getByLabelText('Second'));
  });

  it('renders without a label', () => {
    render(<Input placeholder="no label" />);
    expect(screen.getByPlaceholderText('no label')).toBeInTheDocument();
  });

  it('reflects the value prop and fires onChange when typing', async () => {
    const onChange = vi.fn();
    render(<Input value="" onChange={onChange} placeholder="type here" />);
    await userEvent.type(screen.getByPlaceholderText('type here'), 'a');
    expect(onChange).toHaveBeenCalled();
  });

  it('shows an error message and marks the field invalid', () => {
    render(<Input error="Required" placeholder="p" />);
    const field = screen.getByPlaceholderText('p');
    expect(screen.getByText('Required')).toBeInTheDocument();
    expect(field).toHaveClass('border-coral');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    // The message is announced with the field rather than sitting beside it.
    expect(field).toHaveAccessibleDescription('Required');
  });

  it('does not apply the error border when there is no error', () => {
    render(<Input placeholder="ok" />);
    const field = screen.getByPlaceholderText('ok');
    expect(field).not.toHaveClass('border-coral');
    expect(field).not.toHaveAttribute('aria-invalid');
  });

  it('forwards arbitrary input attributes such as type', () => {
    render(<Input type="password" placeholder="pw" />);
    expect(screen.getByPlaceholderText('pw')).toHaveAttribute('type', 'password');
  });

  it('forwards a ref to the input element', () => {
    const ref = { current: null as HTMLInputElement | null };
    render(<Input ref={ref} />);
    expect(ref.current).toBeInstanceOf(HTMLInputElement);
  });

  it('puts layout classes on the whole field, so it grows inside a row', () => {
    const { container } = render(<Input placeholder="url" wrapperClassName="flex-1" className="text-center" />);
    expect(container.firstChild).toHaveClass('flex-1');
    expect(screen.getByPlaceholderText('url')).toHaveClass('text-center');
    expect(screen.getByPlaceholderText('url')).not.toHaveClass('flex-1');
  });

  it('keeps an email field left-to-right so a numeric address is not shown reversed', () => {
    render(<Input label="Email" type="email" defaultValue="123@example.com" />);
    expect(screen.getByLabelText('Email')).toHaveAttribute('dir', 'ltr');
  });

  it('lets an explicit direction win, and leaves other fields on the page direction', () => {
    render(<><Input label="A" type="email" dir="rtl" /><Input label="B" /></>);
    expect(screen.getByLabelText('A')).toHaveAttribute('dir', 'rtl');
    expect(screen.getByLabelText('B')).not.toHaveAttribute('dir');
  });
});
