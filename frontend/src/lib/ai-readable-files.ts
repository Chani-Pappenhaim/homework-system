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

export function isAiReadableFile(fileName: string): boolean {
  const dot = fileName.lastIndexOf('.');
  if (dot < 0) return false;
  return READABLE_EXTENSIONS.has(fileName.slice(dot + 1).toLowerCase());
}
