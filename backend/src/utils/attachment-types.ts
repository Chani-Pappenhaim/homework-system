import { AppError } from './errors';
import { extensionOf } from './mime';

// Which files may be attached to a lesson or course. Keep in step with
// frontend/src/lib/attachment-validation.ts, which checks the same rules before uploading.

const MB = 1024 * 1024;

export const MAX_VIDEO_BYTES = 500 * MB;
export const MAX_ATTACHMENT_FILE_BYTES = 100 * MB;

const VIDEO = ['mp4', 'm4v', 'mov', 'wmv', 'avi', 'mkv', 'webm', 'mpeg', 'mpg', '3gp', 'ogv', 'flv'];

export const ATTACHMENT_EXTENSIONS: ReadonlySet<string> = new Set([
  'pdf', 'doc', 'docx', 'docm', 'dot', 'dotx', 'odt', 'rtf', 'txt', 'md', 'markdown', 'csv', 'tsv', 'epub',
  'xls', 'xlsx', 'xlsm', 'xlsb', 'ods',
  'ppt', 'pptx', 'pptm', 'pps', 'ppsx', 'potx', 'odp', 'pages', 'numbers', 'key',
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'tif', 'tiff', 'heic', 'heif', 'avif',
  'mp3', 'm4a', 'wav', 'ogg', 'oga', 'aac', 'flac', 'wma', 'opus', 'amr', 'aiff',
  ...VIDEO,
  'zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2',
  'json', 'xml', 'yml', 'yaml', 'ini', 'log', 'html', 'htm', 'css', 'scss', 'js', 'jsx', 'ts', 'tsx', 'py', 'ipynb',
  'java', 'cs', 'c', 'cpp', 'h', 'hpp', 'go', 'rb', 'php', 'kt', 'swift', 'sql', 'sh', 'r', 'rs', 'dart', 'vue',
]);

const sizeLabel = (bytes: number) => `${Math.round(bytes / MB)}MB`;

/** Refuses, naming the file and the reason, a file that may not be attached: unknown type, empty, or too big. */
export function assertAttachmentAllowed(name: string, bytes: number): void {
  const ext = extensionOf(name);
  if (!ext) {
    throw new AppError('Attachment has no extension', `"${name}" לא הועלה: לקובץ אין סיומת, ולכן אי אפשר לדעת מה סוגו`, 400);
  }
  if (!ATTACHMENT_EXTENSIONS.has(ext)) {
    throw new AppError(
      `Attachment type not allowed: ${ext}`,
      `"${name}" לא הועלה: סוג הקובץ (${ext}) אינו נתמך. אפשר לצרף מסמכים, תמונות, שמע, וידאו, קבצי דחיסה וקבצי קוד`,
      400
    );
  }
  if (bytes === 0) throw new AppError('Attachment is empty', `"${name}" לא הועלה: הקובץ ריק`, 400);
  const isVideo = VIDEO.includes(ext);
  const limit = isVideo ? MAX_VIDEO_BYTES : MAX_ATTACHMENT_FILE_BYTES;
  if (bytes > limit) {
    throw new AppError(
      'Attachment too large',
      `"${name}" לא הועלה: הקובץ גדול מדי (${sizeLabel(bytes)}, המקסימום ל${isVideo ? 'וידאו' : 'קובץ מסוג זה'} הוא ${sizeLabel(limit)})`,
      400
    );
  }
}
