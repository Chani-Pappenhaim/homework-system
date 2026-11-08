import { describe, it, expect } from 'vitest';
import { fileNameFrom } from '@/lib/utils';

describe('fileNameFrom', () => {
  it('reads the UTF-8 name the server gave, with the course and group in it', () => {
    const name = 'נוכחות ריאקט סמינר קבוצה א.xlsx';
    const res = { headers: { 'content-disposition': `attachment; filename="_.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}` } };
    expect(fileNameFrom(res, 'fallback.xlsx')).toBe(name);
  });

  it('reads the plain name when there is no UTF-8 one', () => {
    expect(fileNameFrom({ headers: { 'content-disposition': 'attachment; filename=students-import-template.xlsx' } }, 'x.xlsx'))
      .toBe('students-import-template.xlsx');
  });

  it('works with headers that are read through get()', () => {
    const headers = { get: (h: string) => (h === 'content-disposition' ? "attachment; filename*=UTF-8''a%20b.zip" : undefined) };
    expect(fileNameFrom({ headers }, 'x.zip')).toBe('a b.zip');
  });

  it('falls back when the server named nothing, or the header cannot be read', () => {
    expect(fileNameFrom({ headers: {} }, 'fallback.xlsx')).toBe('fallback.xlsx');
    expect(fileNameFrom({}, 'fallback.xlsx')).toBe('fallback.xlsx');
  });
});
