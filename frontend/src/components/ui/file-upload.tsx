import { useEffect, useRef, useState } from 'react';
import { Upload, X, FileText } from 'lucide-react';
import { cn } from '@/lib/utils';
import { getFileKind } from '@/lib/file-type';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

interface FileUploadProps {
  /** Called with the confirmed file; in `multiple` mode it is `onFiles` that receives the confirmed files instead. */
  onFile: (file: File, name?: string) => void;
  /** Lets several files be chosen at once; they are then confirmed together and handed over as a list. */
  onFiles?: (files: File[], name?: string) => void;
  /** A reason to turn a file away (shown by its name), or null to take it. */
  validate?: (file: File) => string | null;
  accept?: string;
  label?: string;
  className?: string;
  /** When true, after picking a file the user can give it a display name before uploading. */
  withName?: boolean;
  /** Small print under the drop zone (e.g. which types can be previewed). */
  hint?: React.ReactNode;
  /** Text of the button that confirms the chosen file. */
  confirmLabel?: string;
}

function FileUpload({ onFile, onFiles, validate, accept, label = 'גרור קובץ לכאן או לחצי לבחירה', className, withName, hint, confirmLabel = 'העלה קובץ' }: FileUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [staged, setStaged] = useState<File | null>(null);
  const [name, setName] = useState('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [stagedMany, setStagedMany] = useState<File[]>([]);
  const [rejections, setRejections] = useState<string[]>([]);
  const multiple = Boolean(onFiles);

  useEffect(() => {
    if (!staged) { setPreviewUrl(null); return; }
    const kind = getFileKind(staged.name);
    if (kind !== 'image' && kind !== 'video') { setPreviewUrl(null); return; }
    const url = URL.createObjectURL(staged);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [staged]);

  /** Takes the chosen files: those the validator turns away are reported, the rest are staged. */
  function pickFiles(files: File[]) {
    const accepted: File[] = [];
    const reasons: string[] = [];
    for (const file of multiple ? files : files.slice(0, 1)) {
      const reason = validate?.(file) ?? null;
      if (reason) reasons.push(reason); else accepted.push(file);
    }
    setRejections(reasons);
    if (accepted.length === 1) pick(accepted[0]!);
    else if (accepted.length > 1) setStagedMany(accepted);
  }

  function pick(file: File) {
    setStaged(file);
    // Default the name to the original filename without its extension
    if (withName) setName(file.name.replace(/\.[^.]+$/, ''));
  }

  function confirmUpload() {
    if (!staged) return;
    if (onFiles) onFiles([staged], withName ? name : undefined);
    else onFile(staged, withName ? name : undefined);
    setStaged(null);
    setName('');
    setRejections([]);
  }

  function confirmMany() {
    onFiles?.(stagedMany);
    setStagedMany([]);
    setRejections([]);
  }

  function cancel() {
    setStaged(null);
    setStagedMany([]);
    setName('');
    setRejections([]);
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragOver(false);
    const files = Array.from(e.dataTransfer.files);
    if (files.length) pickFiles(files);
  }

  const rejected = rejections.length > 0 && (
    <ul role="alert" className="space-y-0.5 text-xs text-coral">
      {rejections.map((r) => <li key={r}>{r}</li>)}
    </ul>
  );

  // Several files were chosen: list them and confirm them together.
  if (stagedMany.length > 0) {
    return (
      <div className={cn('border-2 border-[#EEEBF5] rounded-input p-4 space-y-3', className)}>
        <p className="text-sm text-[#6B7280]">נבחרו {stagedMany.length} קבצים:</p>
        <ul className="max-h-40 space-y-1 overflow-y-auto text-sm text-[#1A1830]">
          {stagedMany.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center gap-2">
              <FileText size={14} className="shrink-0 text-ink/50" />
              <span className="min-w-0 flex-1 truncate" dir="auto">{f.name}</span>
              <button
                type="button"
                aria-label={`הסרת ${f.name}`}
                onClick={() => setStagedMany((prev) => prev.filter((_, j) => j !== i))}
                className="shrink-0 text-[#9CA3AF] hover:text-[#1A1830]"
              >
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
        {rejected}
        <div className="flex gap-2">
          <Button size="sm" onClick={confirmMany}>{`העלה ${stagedMany.length} קבצים`}</Button>
          <Button size="sm" variant="outline" onClick={cancel}>ביטול</Button>
        </div>
      </div>
    );
  }

  // A file was chosen: show a preview and require explicit confirmation before uploading.
  if (staged) {
    const kind = getFileKind(staged.name);
    return (
      <div className={cn('border-2 border-[#EEEBF5] rounded-input p-4 space-y-3', className)}>
        <div className="flex items-center gap-3">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-ground/50">
            {kind === 'image' && previewUrl ? (
              <img src={previewUrl} alt={staged.name} className="h-full w-full object-cover" />
            ) : kind === 'video' && previewUrl ? (
              <video src={previewUrl} className="h-full w-full object-cover" muted />
            ) : (
              <FileText size={22} className="text-ink/50" />
            )}
          </div>
          <p className="min-w-0 flex-1 truncate text-sm text-[#6B7280]">
            קובץ נבחר: <span className="font-medium text-[#1A1830]">{staged.name}</span>
          </p>
          <button type="button" onClick={cancel} className="text-[#9CA3AF] hover:text-[#1A1830] flex-shrink-0">
            <X size={16} />
          </button>
        </div>
        {withName && (
          <Input
            label="שם הקובץ"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="שם לתצוגה"
          />
        )}
        {rejected}
        <div className="flex gap-2">
          <Button size="sm" onClick={confirmUpload} disabled={withName && !name.trim()}>{confirmLabel}</Button>
          <Button size="sm" variant="outline" onClick={cancel}>ביטול</Button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'cursor-pointer border border-dashed p-6 text-center transition-colors duration-150 ease-linear',
        dragOver ? 'border-rule bg-butter/25' : 'border-rule/40 hover:border-rule hover:bg-butter/10',
        className
      )}
      onClick={() => inputRef.current?.click()}
      onDrop={handleDrop}
      onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
      onDragLeave={() => setDragOver(false)}
    >
      <Upload className="mx-auto mb-2 text-ink/60" size={24} />
      <p className="text-sm font-bold text-ink/70">{label}</p>
      {hint && <div className="mt-1 text-xs text-ink/50">{hint}</div>}
      {rejections.length > 0 && <div className="mt-2" onClick={(e) => e.stopPropagation()}>{rejected}</div>}
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        className="hidden"
        onChange={(e) => { const files = Array.from(e.target.files ?? []); if (files.length) pickFiles(files); e.target.value = ''; }}
      />
    </div>
  );
}

export { FileUpload };
