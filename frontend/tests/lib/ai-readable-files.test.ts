import { describe, expect, it } from 'vitest';
import { isAiReadableFile } from '@/lib/ai-readable-files';

describe('isAiReadableFile', () => {
  it.each(['notes.docx', 'slides.PPTX', 'book.pdf', 'shot.png', 'main.py', 'data.csv'])('accepts %s', (name) => {
    expect(isAiReadableFile(name)).toBe(true);
  });

  it.each(['archive.zip', 'lecture.mp4', 'old.doc', 'noextension', 'trailingdot.'])('rejects %s', (name) => {
    expect(isAiReadableFile(name)).toBe(false);
  });
});
