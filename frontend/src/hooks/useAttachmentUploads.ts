import { useCallback, useState } from 'react';
import { useToast } from '@/components/ui/toast';
import { getApiErrorMessage } from '@/lib/errors';

export interface UploadProgress {
  /** 1-based position of the file being sent. */
  index: number;
  total: number;
  percent: number;
}

const ERROR_TOAST_MS = 9000;

/**
 * Sends the chosen files one after another, so one failure does not stop the rest,
 * then reports what went up and, by name and reason, what did not.
 */
export function useAttachmentUploads({ uploadOne, onUploaded }: {
  uploadOne: (file: File, name: string | undefined, onProgress: (percent: number) => void) => Promise<unknown>;
  /** Called once when at least one file went up. */
  onUploaded: () => void;
}) {
  const toast = useToast();
  const [progress, setProgress] = useState<UploadProgress | null>(null);

  const upload = useCallback(async (files: File[], name?: string) => {
    const failures: string[] = [];
    let uploaded = 0;
    for (const [i, file] of files.entries()) {
      const at = (percent: number) => setProgress({ index: i + 1, total: files.length, percent });
      at(0);
      try {
        // A display name only makes sense for a single file.
        await uploadOne(file, files.length === 1 ? name : undefined, at);
        uploaded++;
      } catch (e) {
        failures.push(`"${file.name}": ${getApiErrorMessage(e, 'ההעלאה נכשלה')}`);
      }
    }
    setProgress(null);
    if (uploaded > 0) {
      onUploaded();
      toast.success(uploaded === 1 ? 'הקובץ הועלה' : `הועלו ${uploaded} קבצים`);
    }
    if (failures.length > 0) {
      const head = failures.length === 1 ? 'קובץ אחד לא הועלה' : `${failures.length} קבצים לא הועלו`;
      toast.show(`${head} - ${failures.join(' | ')}`, 'error', ERROR_TOAST_MS);
    }
  }, [uploadOne, onUploaded, toast]);

  const label = (idle: string) => {
    if (!progress) return idle;
    return progress.total > 1
      ? `מעלה ${progress.index} מתוך ${progress.total}... ${progress.percent}%`
      : `מעלה... ${progress.percent}%`;
  };

  return { upload, isUploading: progress !== null, label };
}
