import { describe, expect, it } from 'vitest';
import { isAiReadableFile } from '@/lib/ai-readable-files';

describe('isAiReadableFile', () => {
  it.each(['notes.docx', 'slides.PPTX', 'book.pdf', 'shot.png', 'main.py', 'data.csv'])('accepts %s', (name) => {
    expect(isAiReadableFile(name)).toBe(true);
  });

  it.each(['archive.zip', 'lecture.mp4', 'old.doc', 'noextension', 'trailingdot.'])('rejects %s', (name) => {
    expect(isAiReadableFile(name)).toBe(false);
  });

  it('falls back to the extension the server reports when the stored name has none', () => {
    expect(isAiReadableFile('שיעור 3', 'pdf')).toBe(true);
    expect(isAiReadableFile('שיעור 3', 'ZIP')).toBe(false);
    expect(isAiReadableFile('שיעור 3')).toBe(false);
  });

  it('trusts the name when it has an extension', () => {
    expect(isAiReadableFile('notes.docx', 'zip')).toBe(true);
  });
});
