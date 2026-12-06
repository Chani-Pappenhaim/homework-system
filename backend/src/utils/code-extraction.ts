import AdmZip from 'adm-zip';
import mammoth from 'mammoth';
import { fileExtension, toDeliveryUrl } from './storage';
import { githubHeaders, getRepoStatus } from './github';

const CODE_EXTENSIONS = ['.js', '.ts', '.jsx', '.tsx', '.py', '.html', '.css', '.java', '.cs', '.cpp', '.c'];

/** How much of a submission the AI review reads: how many code files, and how large each may be. */
export interface ReviewLimits {
  maxFiles: number;
  /** Bytes, as GitHub and the zip directory report a file's size. */
  maxFileChars: number;
}

export const DEFAULT_REVIEW_LIMITS: ReviewLimits = { maxFiles: 20, maxFileChars: 5000 };
// For assignments the teacher marked as large exercises; roughly triples the tokens of a review.
export const LARGE_REVIEW_LIMITS: ReviewLimits = { maxFiles: 50, maxFileChars: 12_000 };

/** Tells the AI which code files were left out, so an omitted file is not read as never written. */
function leftOutNote(tooLarge: string[], overLimit: number, limits: ReviewLimits): string {
  const parts: string[] = [];
  if (tooLarge.length) parts.push(`ארוכים מ-${limits.maxFileChars} תווים: ${tooLarge.join(', ')}`);
  if (overLimit) parts.push(`${overLimit} קבצים נוספים מעבר למגבלה של ${limits.maxFiles} קבצים`);
  return parts.length ? `\n\n[קבצי קוד שלא נכללו בבדיקה - ${parts.join('; ')}]` : '';
}

/**
 * The code files of a public repo, as they are at `ref`: the latest commit, or a
 * tag the teacher named. A tag the repo does not have fails with `missingTag`.
 */
export async function fetchGithubCode(
  githubUrl: string, limits: ReviewLimits = DEFAULT_REVIEW_LIMITS, ref = 'HEAD'
): Promise<string> {
  const match = githubUrl.match(/github\.com\/([^/]+)\/([^/]+)/);
  if (!match) throw new Error('Invalid GitHub URL');
  const [, owner, repo] = match;

  const apiUrl = `https://api.github.com/repos/${owner}/${repo}/git/trees/${ref}?recursive=1`;
  const treeRes = await fetch(apiUrl, { headers: githubHeaders() });
  if (!treeRes.ok) {
    // Both a missing repo and a missing tag are a 404; the repo itself tells them apart.
    if (treeRes.status === 404 && ref !== 'HEAD' && (await getRepoStatus(owner!, repo!)) === 'exists') {
      throw Object.assign(new Error(`GitHub: repo ${owner}/${repo} has no tag ${ref}`), { status: 404, missingTag: ref });
    }
    const detail = treeRes.status === 404 ? ` - repo ${owner}/${repo} not found or private` : '';
    throw Object.assign(new Error(`GitHub API error: ${treeRes.status}${detail}`), { status: treeRes.status });
  }
  const tree = await treeRes.json() as any;

  const codeFiles = (tree.tree || []).filter((f: any) =>
    f.type === 'blob' && CODE_EXTENSIONS.some((ext) => f.path.endsWith(ext)) &&
    !f.path.includes('node_modules') && !f.path.includes('.min.')
  );
  // Filter by size before applying the file limit so an oversized file does not displace one that fits.
  const tooLarge: string[] = codeFiles.filter((f: any) => f.size > limits.maxFileChars).map((f: any) => f.path);
  const fitting = codeFiles.filter((f: any) => !(f.size > limits.maxFileChars));
  const files = fitting.slice(0, limits.maxFiles);

  const contents: string[] = [];
  for (const file of files) {
    const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${file.path}`;
    const res = await fetch(rawUrl, { headers: { 'User-Agent': 'homework-app' } });
    if (!res.ok) continue;
    const text = await res.text();
    if (text.length > limits.maxFileChars) { tooLarge.push(file.path); continue; }
    contents.push(`--- ${file.path} ---\n${text}`);
  }

  if (!contents.length) return '';
  return contents.join('\n\n') + leftOutNote(tooLarge, fitting.length - files.length, limits);
}

// Longer diffs are truncated, not dropped; the code itself is reviewed in full anyway.
const DIFF_MAX_CHARS = 40_000;

/**
 * What changed in the repo's code files from tag `base` to `head` (a tag, or the
 * default branch when none is given), as GitHub's compare shows it. A tag the
 * repo does not have fails with `missingTag`. Empty when no code file changed.
 */
export async function fetchGithubDiff(githubUrl: string, base: string, head?: string): Promise<string> {
  const match = githubUrl.match(/github\.com\/([^/]+)\/([^/]+)/);
  if (!match) throw new Error('Invalid GitHub URL');
  const [, owner, repo] = match;
  const api = `https://api.github.com/repos/${owner}/${repo}`;

  let to = head;
  if (!to) {
    const repoRes = await fetch(api, { headers: githubHeaders() });
    if (!repoRes.ok) throw Object.assign(new Error(`GitHub API error: ${repoRes.status}`), { status: repoRes.status });
    to = String(((await repoRes.json()) as any).default_branch || 'main');
  }

  const res = await fetch(`${api}/compare/${base}...${to}`, { headers: githubHeaders() });
  if (!res.ok) {
    // The repo and `head` were read just before, so a 404 here is the base tag.
    if (res.status === 404) {
      throw Object.assign(new Error(`GitHub: repo ${owner}/${repo} has no tag ${base}`), { status: 404, missingTag: base });
    }
    throw Object.assign(new Error(`GitHub API error: ${res.status}`), { status: res.status });
  }
  const compare = await res.json() as any;

  const changes = (compare.files || [])
    .filter((f: any) => CODE_EXTENSIONS.some((ext) => f.filename.endsWith(ext)) && !f.filename.includes('node_modules') && !f.filename.includes('.min.'))
    // GitHub leaves the patch out of a file whose change is too large to show.
    .map((f: any) => `--- ${f.filename} (${f.status}) ---\n${f.patch ?? '[השינוי בקובץ גדול מכדי להציג]'}`);
  const text = changes.join('\n\n');
  return text.length > DIFF_MAX_CHARS ? `${text.slice(0, DIFF_MAX_CHARS)}\n[...השינויים קוצרו]` : text;
}

// Word and PowerPoint files inside a zip are read as text too, with caps of their own.
const ZIP_DOCUMENT_EXTENSIONS = ['.docx', '.pptx'];
const ZIP_DOCUMENT_MAX_BYTES = 5 * 1024 * 1024;
const ZIP_DOCUMENT_MAX_CHARS = 20_000;

export async function extractZipCode(buffer: Buffer, limits: ReviewLimits = DEFAULT_REVIEW_LIMITS): Promise<string> {
  const zip = new AdmZip(buffer);
  const isDocument = (name: string) => ZIP_DOCUMENT_EXTENSIONS.some((ext) => name.toLowerCase().endsWith(ext));
  const tooLarge: string[] = [];
  const readable = zip
    .getEntries()
    .filter((entry) => {
      const name = entry.entryName;
      const baseName = name.split('/').pop() ?? '';
      if (entry.isDirectory || name.includes('node_modules/') || name.includes('dist/') || name.includes('.min.')) return false;
      // macOS resource forks and Word's "~$" lock files look like documents but hold none.
      if (name.startsWith('__MACOSX/') || baseName.startsWith('~$')) return false;
      // Check the declared size before getData() inflates the entry; that is what stops a zip bomb.
      if (isDocument(name)) return entry.header.size <= ZIP_DOCUMENT_MAX_BYTES;
      if (!CODE_EXTENSIONS.some((ext) => name.endsWith(ext))) return false;
      if (entry.header.size > limits.maxFileChars) { tooLarge.push(name); return false; }
      return true;
    });
  const entries = readable.slice(0, limits.maxFiles);

  const contents: string[] = [];
  for (const entry of entries) {
    let text: string;
    if (isDocument(entry.entryName)) {
      const data = entry.getData();
      // A damaged document is left out; the rest of the zip is still worth reviewing.
      try {
        text = entry.entryName.toLowerCase().endsWith('.docx') ? await extractDocxText(data) : extractPptxText(data);
      } catch {
        continue;
      }
      if (!text.trim()) continue;
      if (text.length > ZIP_DOCUMENT_MAX_CHARS) text = `${text.slice(0, ZIP_DOCUMENT_MAX_CHARS)}\n[...הקובץ קוצר]`;
    } else {
      text = entry.getData().toString('utf8');
    }
    contents.push(`--- ${entry.entryName} ---\n${text}`);
  }

  if (!contents.length) return '';
  return contents.join('\n\n') + leftOutNote(tooLarge, readable.length - entries.length, limits);
}

export async function extractDocxText(buffer: Buffer): Promise<string> {
  const result = await mammoth.extractRawText({ buffer });
  return result.value;
}

// ---- lesson attachments (quiz generation) ---------------------------------
export const ATTACHMENT_MAX_FILES = 10;
const ATTACHMENT_MAX_FILE_CHARS = 5000;
// Larger files are videos or scanned books, not worth downloading.
const ATTACHMENT_MAX_BYTES = 20 * 1024 * 1024;
// Per-file and overall download limits, so a hung download cannot stall generation.
const ATTACHMENT_FETCH_TIMEOUT_MS = 15_000;
const ATTACHMENT_TOTAL_BUDGET_MS = 60_000;
// A larger slide entry is treated as a zip bomb.
const PPTX_MAX_SLIDE_BYTES = 1024 * 1024;
// PDFs and images go inline base64-encoded (a third larger); Google refuses requests over 20MB.
export const ATTACHMENT_INLINE_MAX_TOTAL_BYTES = 14 * 1024 * 1024;

/** Read as plain UTF-8 text. */
const TEXT_EXTENSIONS = new Set([
  'txt', 'md', 'csv', 'json', 'xml', 'sql', 'sh', 'yml', 'yaml',
  ...CODE_EXTENSIONS.map((ext) => ext.slice(1)),
]);

/** Formats sent to Gemini as the file itself, since it reads PDFs and images natively. */
const INLINE_MIME_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
};

const extensionOf = (name: string) => name.split('.').pop()?.toLowerCase() ?? '';

/**
 * The file's name with its extension. Older uploads were stored under a display
 * name without one, so the extension then comes from the file's URL.
 */
export function nameWithExtension(file: { name: string; url?: string | null }): string {
  if (/\.[A-Za-z0-9]+$/.test(file.name)) return file.name;
  const ext = file.url ? fileExtension({ url: file.url }) : '';
  return ext ? `${file.name}.${ext}` : file.name;
}

/** Whether quiz generation can use this file, as text or as an inline file. */
export function isQuizReadableFile(name: string): boolean {
  const ext = extensionOf(name);
  return ext === 'docx' || ext === 'pptx' || TEXT_EXTENSIONS.has(ext) || ext in INLINE_MIME_TYPES;
}

/** Files quiz generation will skip: unusable formats and anything past the file limit. */
export function quizExcludedFiles(names: string[]): string[] {
  // Counted like extractLessonFiles: only usable files count toward the limit.
  let readable = 0;
  return names.filter((name) => !isQuizReadableFile(name) || ++readable > ATTACHMENT_MAX_FILES);
}

function decodeXmlEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (whole, entity: string) => {
    const lower = entity.toLowerCase();
    if (lower.startsWith('#x')) return String.fromCodePoint(parseInt(lower.slice(2), 16));
    if (lower.startsWith('#')) return String.fromCodePoint(parseInt(lower.slice(1), 10));
    return ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" } as Record<string, string>)[lower] ?? whole;
  });
}

/** Text of a PowerPoint deck, slide by slide. */
export function extractPptxText(buffer: Buffer): string {
  const slideNumber = (entryName: string) => Number(entryName.match(/slide(\d+)\.xml$/)?.[1] ?? 0);
  const slides = new AdmZip(buffer)
    .getEntries()
    .filter((e) => /^ppt\/slides\/slide\d+\.xml$/.test(e.entryName) && e.header.size <= PPTX_MAX_SLIDE_BYTES)
    .sort((a, b) => slideNumber(a.entryName) - slideNumber(b.entryName));

  return slides
    .map((entry) => {
      const xml = entry.getData().toString('utf8');
      const paragraphs = xml
        .split('</a:p>')
        .map((p) => [...p.matchAll(/<a:t(?:\s[^>]*)?>([^<]*)<\/a:t>/g)].map((m) => decodeXmlEntities(m[1]!)).join(''))
        .filter((line) => line.trim());
      return paragraphs.length ? `שקופית ${slideNumber(entry.entryName)}:\n${paragraphs.join('\n')}` : '';
    })
    .filter(Boolean)
    .join('\n\n');
}

export type SkippedFileReason = 'unsupported' | 'too-large' | 'unreadable' | 'empty' | 'timeout' | 'too-many';

/** A file handed to Gemini as-is (see INLINE_MIME_TYPES). */
export interface InlineAttachment {
  name: string;
  mimeType: string;
  /** base64 */
  data: string;
}

export interface LessonFilesExtraction {
  /** Ready to append to the prompt; empty when no file had text. */
  text: string;
  inline: InlineAttachment[];
  used: string[];
  skipped: { name: string; reason: SkippedFileReason }[];
}

/**
 * Content of lesson files for Gemini: text for documents and slides, the file
 * itself for PDFs and images. Unusable files are skipped and reported, not fatal.
 */
export async function extractLessonFiles(
  files: { name: string; url: string; sizeBytes?: bigint | number | null }[]
): Promise<LessonFilesExtraction> {
  const result: LessonFilesExtraction = { text: '', inline: [], used: [], skipped: [] };
  const contents: string[] = [];
  const deadline = Date.now() + ATTACHMENT_TOTAL_BUDGET_MS;
  let inlineBytes = 0;
  let attempted = 0;

  for (const file of files) {
    const typedName = nameWithExtension(file);
    const ext = extensionOf(typedName);
    const skip = (reason: SkippedFileReason) => result.skipped.push({ name: file.name, reason });

    if (!isQuizReadableFile(typedName)) { skip('unsupported'); continue; }
    // Reported rather than silently dropped, so the teacher knows it was not read.
    if (++attempted > ATTACHMENT_MAX_FILES) { skip('too-many'); continue; }
    if (file.sizeBytes != null && Number(file.sizeBytes) > ATTACHMENT_MAX_BYTES) { skip('too-large'); continue; }
    const mimeType = INLINE_MIME_TYPES[ext];
    if (mimeType && file.sizeBytes != null && inlineBytes + Number(file.sizeBytes) > ATTACHMENT_INLINE_MAX_TOTAL_BYTES) {
      skip('too-large');
      continue;
    }

    const remaining = deadline - Date.now();
    if (remaining <= 0) { skip('timeout'); continue; }

    try {
      const res = await fetch(toDeliveryUrl(file.url), {
        signal: AbortSignal.timeout(Math.min(ATTACHMENT_FETCH_TIMEOUT_MS, remaining)),
      });
      if (!res.ok) { skip('unreadable'); continue; }
      // Older rows have no sizeBytes; the response header is the next best check.
      if (Number(res.headers.get('content-length') ?? 0) > ATTACHMENT_MAX_BYTES) { skip('too-large'); continue; }

      if (mimeType) {
        const buffer = Buffer.from(await res.arrayBuffer());
        if (buffer.length === 0) { skip('empty'); continue; }
        // Checked again on the real size: older rows have no sizeBytes.
        if (inlineBytes + buffer.length > ATTACHMENT_INLINE_MAX_TOTAL_BYTES) { skip('too-large'); continue; }
        inlineBytes += buffer.length;
        result.inline.push({ name: file.name, mimeType, data: buffer.toString('base64') });
        result.used.push(file.name);
        continue;
      }

      let text: string;
      if (ext === 'docx') text = await extractDocxText(Buffer.from(await res.arrayBuffer()));
      else if (ext === 'pptx') text = extractPptxText(Buffer.from(await res.arrayBuffer()));
      else text = await res.text();

      if (!text.trim()) { skip('empty'); continue; }
      contents.push(`--- ${file.name} ---\n${text.slice(0, ATTACHMENT_MAX_FILE_CHARS)}`);
      result.used.push(file.name);
    } catch (err: any) {
      skip(err?.name === 'TimeoutError' || err?.name === 'AbortError' ? 'timeout' : 'unreadable');
    }
  }

  result.text = contents.join('\n\n');
  return result;
}
