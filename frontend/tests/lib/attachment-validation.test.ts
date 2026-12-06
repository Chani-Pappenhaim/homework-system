import { describe, it, expect } from 'vitest';
import {
  ATTACHMENT_ACCEPT, ATTACHMENT_EXTENSIONS, MAX_ATTACHMENT_BYTES, MAX_VIDEO_BYTES, attachmentProblem,
} from '@/lib/attachment-validation';

const file = (name: string, size = 1000) => ({ name, size });

describe('attachmentProblem', () => {
  it.each([
    'דף עבודה.pdf', 'a.doc', 'a.docx', 'a.xls', 'a.xlsx', 'a.ppt', 'a.pptx', 'a.txt', 'a.md', 'a.csv',
    'a.zip', 'a.rar', 'a.7z', 'a.png', 'a.JPG', 'a.webp', 'a.heic', 'a.mp3', 'a.m4a', 'a.wav',
    'a.mp4', 'a.mov', 'a.WMV', 'a.avi', 'a.mkv', 'a.webm', 'a.py', 'a.java', 'a.ipynb', 'a.sql',
  ])('takes %s', (name) => {
    expect(attachmentProblem(file(name))).toBeNull();
  });

  it.each(['setup.exe', 'a.msi', 'a.dll', 'a.apk', 'a.xyz', 'a.bat'])('turns away %s, naming the file and the type', (name) => {
    const problem = attachmentProblem(file(name))!;
    expect(problem).toContain(`"${name}"`);
    expect(problem).toContain('סוג הקובץ');
  });

  it('turns away a file with no extension and an empty file', () => {
    expect(attachmentProblem(file('README'))).toContain('סיומת');
    expect(attachmentProblem(file('a.pdf', 0))).toContain('ריק');
  });

  it('limits documents to 100MB and videos to 500MB, and says which', () => {
    const MB = 1024 * 1024;
    expect(attachmentProblem(file('a.pdf', MAX_ATTACHMENT_BYTES))).toBeNull();
    expect(attachmentProblem(file('a.pdf', MAX_ATTACHMENT_BYTES + MB))).toContain('100MB');
    expect(attachmentProblem(file('a.wmv', MAX_VIDEO_BYTES))).toBeNull();
    expect(attachmentProblem(file('a.wmv', MAX_VIDEO_BYTES + MB))).toContain('וידאו');
  });

  it('offers every allowed extension to the file picker', () => {
    const accepted = ATTACHMENT_ACCEPT.split(',');
    expect(accepted).toHaveLength(ATTACHMENT_EXTENSIONS.size);
    expect(accepted).toContain('.wmv');
    expect(accepted).toContain('.docx');
    expect(accepted.every((e) => /^\.[a-z0-9]+$/.test(e))).toBe(true);
  });
});
