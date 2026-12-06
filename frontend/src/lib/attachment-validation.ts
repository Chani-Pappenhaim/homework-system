// Which files may be attached to a lesson or course, checked before anything is uploaded so a
// refused file is named with the reason instead of failing quietly in the storage service.
// Keep the list in step with backend/src/utils/attachment-types.ts.

import { getExtension } from '@/lib/file-type';

const MB = 1024 * 1024;

export const MAX_VIDEO_BYTES = 500 * MB;
export const MAX_ATTACHMENT_BYTES = 100 * MB;

const VIDEO = ['mp4', 'm4v', 'mov', 'wmv', 'avi', 'mkv', 'webm', 'mpeg', 'mpg', '3gp', 'ogv', 'flv'];

export const ATTACHMENT_EXTENSIONS: ReadonlySet<string> = new Set([
  // documents and spreadsheets
  'pdf', 'doc', 'docx', 'docm', 'dot', 'dotx', 'odt', 'rtf', 'txt', 'md', 'markdown', 'csv', 'tsv', 'epub',
  'xls', 'xlsx', 'xlsm', 'xlsb', 'ods',
  'ppt', 'pptx', 'pptm', 'pps', 'ppsx', 'potx', 'odp', 'pages', 'numbers', 'key',
  // images
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'tif', 'tiff', 'heic', 'heif', 'avif',
  // audio
  'mp3', 'm4a', 'wav', 'ogg', 'oga', 'aac', 'flac', 'wma', 'opus', 'amr', 'aiff',
  // video
  ...VIDEO,
  // archives
  'zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2',
  // code and text
  'json', 'xml', 'yml', 'yaml', 'ini', 'log', 'html', 'htm', 'css', 'scss', 'js', 'jsx', 'ts', 'tsx', 'py', 'ipynb',
  'java', 'cs', 'c', 'cpp', 'h', 'hpp', 'go', 'rb', 'php', 'kt', 'swift', 'sql', 'sh', 'r', 'rs', 'dart', 'vue',
]);

/** The `accept` value for a file picker: every allowed extension. */
export const ATTACHMENT_ACCEPT = [...ATTACHMENT_EXTENSIONS].map((e) => `.${e}`).join(',');

const sizeLabel = (bytes: number) => `${Math.round(bytes / MB)}MB`;

/**
 * Why a file cannot be attached, in Hebrew and naming the file, or null when it can.
 * The reason is the type, an empty file, or a size over the limit for its kind.
 */
export function attachmentProblem(file: { name: string; size: number }): string | null {
  const ext = getExtension(file.name);
  if (!ext) return `"${file.name}" לא הועלה: לקובץ אין סיומת, ולכן אי אפשר לדעת מה סוגו`;
  if (!ATTACHMENT_EXTENSIONS.has(ext)) {
    return `"${file.name}" לא הועלה: סוג הקובץ (${ext}) אינו נתמך. אפשר לצרף מסמכים, תמונות, שמע, וידאו, קבצי דחיסה וקבצי קוד`;
  }
  if (file.size === 0) return `"${file.name}" לא הועלה: הקובץ ריק`;
  const limit = VIDEO.includes(ext) ? MAX_VIDEO_BYTES : MAX_ATTACHMENT_BYTES;
  if (file.size > limit) {
    return `"${file.name}" לא הועלה: הקובץ גדול מדי (${sizeLabel(file.size)}, המקסימום ל${VIDEO.includes(ext) ? 'וידאו' : 'קובץ מסוג זה'} הוא ${sizeLabel(limit)})`;
  }
  return null;
}
