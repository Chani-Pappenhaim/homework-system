/** Lesson file types the AI can read; mirrors the backend's isQuizReadableFile. */
const READABLE_EXTENSIONS = new Set([
  // Documents and slides
  'docx', 'pptx', 'pdf',
  // Images
  'png', 'jpg', 'jpeg', 'webp', 'heic', 'heif',
  // Plain text and code
  'txt', 'md', 'csv', 'json', 'xml', 'sql', 'sh', 'yml', 'yaml',
  'js', 'ts', 'jsx', 'tsx', 'py', 'html', 'css', 'java', 'cs', 'cpp', 'c',
]);

/** The readable types in teacher-facing wording, for the hint under the file list. */
export const AI_READABLE_SUMMARY = 'Word (docx), PowerPoint (pptx), PDF, תמונות (png, jpg, webp), טקסט וקוד';

/**
 * Whether the AI can read a lesson file. Older uploads were stored under a name
 * without an extension, so the file's `extension` (taken from its URL by the
 * server) is used when the name has none.
 */
export function isAiReadableFile(fileName: string, extension?: string): boolean {
  const dot = fileName.lastIndexOf('.');
  const ext = dot >= 0 && dot < fileName.length - 1 ? fileName.slice(dot + 1) : (extension ?? '');
  return READABLE_EXTENSIONS.has(ext.toLowerCase());
}
