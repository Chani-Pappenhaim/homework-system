import { describe, it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ToastProvider } from '@/components/ui/toast';
import { useAttachmentUploads } from '@/hooks/useAttachmentUploads';

const wrapper = ({ children }: { children: ReactNode }) => <ToastProvider>{children}</ToastProvider>;
const f = (name: string) => new File(['x'], name);

describe('useAttachmentUploads', () => {
  it('sends the files one by one, keeps going after a failure and refreshes once', async () => {
    const uploadOne = vi.fn(async (file: File) => {
      if (file.name === 'bad.zip') throw { response: { data: { error: 'הקובץ גדול מדי' } }, isAxiosError: true };
    });
    const onUploaded = vi.fn();
    const { result } = renderHook(() => useAttachmentUploads({ uploadOne, onUploaded }), { wrapper });

    await act(async () => { await result.current.upload([f('a.pdf'), f('bad.zip'), f('c.wmv')], 'ignored'); });

    expect(uploadOne.mock.calls.map((c) => c[0].name)).toEqual(['a.pdf', 'bad.zip', 'c.wmv']);
    // A display name is for a single file only.
    expect(uploadOne.mock.calls.every((c) => c[1] === undefined)).toBe(true);
    expect(onUploaded).toHaveBeenCalledTimes(1);
    expect(result.current.isUploading).toBe(false);
  });

  it('passes the display name through for a single file and does not refresh when nothing went up', async () => {
    const uploadOne = vi.fn(async () => { throw new Error('boom'); });
    const onUploaded = vi.fn();
    const { result } = renderHook(() => useAttachmentUploads({ uploadOne, onUploaded }), { wrapper });
    await act(async () => { await result.current.upload([f('a.pdf')], 'מצגת'); });
    expect(uploadOne).toHaveBeenCalledWith(expect.any(File), 'מצגת', expect.any(Function));
    expect(onUploaded).not.toHaveBeenCalled();
  });

  it('shows the position and percentage while sending', async () => {
    let release!: () => void;
    const uploadOne = vi.fn((_f: File, _n: string | undefined, onProgress: (p: number) => void) => {
      onProgress(40);
      return new Promise<void>((resolve) => { release = resolve; });
    });
    const { result } = renderHook(() => useAttachmentUploads({ uploadOne, onUploaded: () => {} }), { wrapper });
    let done!: Promise<void>;
    act(() => { done = result.current.upload([f('a.pdf'), f('b.pdf')]); });
    expect(result.current.isUploading).toBe(true);
    expect(result.current.label('idle')).toBe('מעלה 1 מתוך 2... 40%');
    await act(async () => { release(); await Promise.resolve(); });
    await act(async () => { release(); await done; });
    expect(result.current.label('idle')).toBe('idle');
  });
});
