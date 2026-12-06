import { describe, it, expect } from 'vitest';
import {
  ATTACHMENT_EXTENSIONS, MAX_ATTACHMENT_FILE_BYTES, MAX_VIDEO_BYTES, assertAttachmentAllowed,
} from '../../src/utils/attachment-types';

const MB = 1024 * 1024;
const reasonOf = (name: string, bytes: number) => {
  try { assertAttachmentAllowed(name, bytes); } catch (e: any) { return e; }
  return null;
};

describe('assertAttachmentAllowed', () => {
  it.each([
    'דף עבודה.pdf', 'a.doc', 'a.docx', 'a.xls', 'a.xlsx', 'a.ppt', 'a.pptx', 'a.txt', 'a.md', 'a.csv',
    'a.zip', 'a.rar', 'a.7z', 'a.png', 'a.JPG', 'a.webp', 'a.heic', 'a.mp3', 'a.m4a', 'a.wav',
    'a.mp4', 'a.mov', 'a.WMV', 'a.avi', 'a.mkv', 'a.webm', 'a.py', 'a.java', 'a.ipynb', 'a.sql',
  ])('takes %s', (name) => {
    expect(reasonOf(name, 1000)).toBeNull();
  });

  it.each(['setup.exe', 'a.msi', 'a.dll', 'a.apk', 'a.scr', 'a.xyz', 'a.bat'])('refuses %s by type and names the file', (name) => {
    const err = reasonOf(name, 1000);
    expect(err).toMatchObject({ status: 400 });
    expect(err.clientMessage ?? err.message).toContain(name);
    expect(err.clientMessage ?? err.message).toContain('סוג הקובץ');
  });

  it('refuses a file with no extension, an empty file, and a name that only looks like a type', () => {
    expect(reasonOf('README', 10)?.clientMessage ?? reasonOf('README', 10)?.message).toContain('סיומת');
    expect(reasonOf('a.pdf', 0)?.clientMessage ?? reasonOf('a.pdf', 0)?.message).toContain('ריק');
    expect(reasonOf('pdf', 10)).not.toBeNull();
    expect(reasonOf('photo.pdf.exe', 10)).not.toBeNull();
  });

  it('limits a document to 100MB and a video to 500MB, saying which limit applied', () => {
    expect(reasonOf('a.pdf', MAX_ATTACHMENT_FILE_BYTES)).toBeNull();
    const doc = reasonOf('a.pdf', MAX_ATTACHMENT_FILE_BYTES + 1);
    expect(doc?.clientMessage ?? doc?.message).toContain('100MB');
    expect(reasonOf('a.mp4', MAX_VIDEO_BYTES)).toBeNull();
    const video = reasonOf('a.wmv', MAX_VIDEO_BYTES + MB);
    expect(video?.clientMessage ?? video?.message).toContain('וידאו');
  });

  it('keeps every allowed extension lower-case and free of dots', () => {
    for (const ext of ATTACHMENT_EXTENSIONS) expect(ext).toMatch(/^[a-z0-9]+$/);
  });
});
