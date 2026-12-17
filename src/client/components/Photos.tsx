import { Camera, FileText, X } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useErrorText } from "../lib/data";
import { uploadFile } from "../lib/image";
import { Button, Notice } from "./ui";

/**
 * A small picture of a stored photo; a PDF shows as a page icon. Opens full size in a new tab.
 * `name` says what it is (a bill, a payment screenshot); the slip-photo wording when left out.
 */
export function PhotoThumb({ id, name }: { id: string; name?: string }) {
  const { t } = useTranslation();
  const [isImage, setIsImage] = useState(true);
  return (
    <a
      href={`/api/files/${id}`}
      target="_blank"
      rel="noreferrer"
      aria-label={name ?? t("slips.photo")}
      className="flex size-24 items-center justify-center overflow-hidden rounded-xl border-2 border-line bg-card"
    >
      {isImage ? (
        <img src={`/api/files/${id}`} alt="" className="size-full object-cover" onError={() => setIsImage(false)} />
      ) : (
        <FileText className="size-10 text-ink-soft" aria-hidden />
      )}
    </a>
  );
}

/** Photos already added, each with a remove button, and a button to take or choose more. */
export function PhotoPicker({
  ids,
  onChange,
  onBusy,
  max = 6,
  label,
  name,
}: {
  ids: string[];
  onChange: (ids: string[]) => void;
  /** Told while a photo is on its way, so the form can hold its save button. */
  onBusy?: (busy: boolean) => void;
  max?: number;
  /** What the add button says; the slip-photo wording when left out. */
  label?: string;
  /** What each photo is, for its thumbnail. */
  name?: string;
}) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const picker = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploading(true);
    onBusy?.(true);
    setError(null);
    let now = ids;
    try {
      for (const file of [...files].slice(0, max - ids.length)) {
        now = [...now, await uploadFile(file)];
        onChange(now);
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setUploading(false);
      onBusy?.(false);
      if (picker.current) picker.current.value = "";
    }
  };

  return (
    <div>
      {ids.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-2">
          {ids.map((id) => (
            <li key={id} className="relative">
              <PhotoThumb id={id} name={name} />
              <button
                type="button"
                aria-label={t("slips.removePhoto")}
                onClick={() => onChange(ids.filter((x) => x !== id))}
                className="absolute -right-2 -top-2 flex size-9 items-center justify-center rounded-full bg-bad text-white"
              >
                <X className="size-5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        ref={picker}
        type="file"
        accept="image/*,application/pdf"
        multiple
        hidden
        onChange={(e) => void add(e.target.files)}
      />
      {ids.length < max && (
        <Button
          variant="plain"
          disabled={uploading}
          icon={<Camera className="size-6 shrink-0" aria-hidden />}
          onClick={() => picker.current?.click()}
        >
          {uploading ? t("slips.uploading") : (label ?? t("slips.addPhoto"))}
        </Button>
      )}
      {error && (
        <div className="mt-2">
          <Notice>{error}</Notice>
        </div>
      )}
    </div>
  );
}

/** A row of stored photos, for a screen that only shows them. */
export function PhotoRow({ ids, name }: { ids: string[]; name?: string }) {
  return (
    <ul className="flex flex-wrap gap-2">
      {ids.map((id) => (
        <li key={id}>
          <PhotoThumb id={id} name={name} />
        </li>
      ))}
    </ul>
  );
}
