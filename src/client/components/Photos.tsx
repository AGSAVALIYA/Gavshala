import { Camera, FileText, Paperclip, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useErrorText } from "../lib/data";
import { uploadFile } from "../lib/image";
import { Button, Notice } from "./ui";
import { FileViewer, fileUrl, setFileKind, useFileKind } from "./Viewer";

/** A phone or tablet, where a button that opens the camera straight away is worth having. */
function useHasCamera() {
  const [touch, setTouch] = useState(() => typeof matchMedia === "function" && matchMedia("(any-pointer: coarse)").matches);
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const query = matchMedia("(any-pointer: coarse)");
    const tell = () => setTouch(query.matches);
    query.addEventListener("change", tell);
    return () => query.removeEventListener("change", tell);
  }, []);
  return touch;
}

/**
 * A small picture of a stored photo; a PDF shows as a page tile. A tap opens it full screen inside the app
 * (see FileViewer), together with the other files in `group` so one can swipe through them.
 * It stays a link to the file, so a long press can still open or save it the phone's own way.
 * `name` says what it is (a bill, a payment screenshot); the slip-photo wording when left out.
 */
export function PhotoThumb({ id, name, group }: { id: string; name?: string; group?: string[] }) {
  const { t } = useTranslation();
  const kind = useFileKind(id);
  const [open, setOpen] = useState(false);
  const ids = group?.includes(id) ? group : [id];
  return (
    <>
      <a
        href={fileUrl(id)}
        target="_blank"
        rel="noreferrer"
        aria-label={name ?? t("slips.photo")}
        data-kind={kind ?? "unknown"}
        onClick={(e) => {
          // A new tab or window asked for on purpose (ctrl or middle click) is left to the browser.
          if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
          e.preventDefault();
          setOpen(true);
        }}
        className="flex size-24 items-center justify-center overflow-hidden rounded-xl border-2 border-line bg-card"
      >
        {kind === "pdf" ? (
          <span className="flex size-full flex-col items-center justify-center gap-1 bg-bad/10 text-bad">
            <FileText className="size-9" aria-hidden />
            <span className="text-sm font-bold">{t("files.pdf")}</span>
          </span>
        ) : (
          <img
            src={fileUrl(id)}
            alt=""
            className="size-full object-cover"
            onLoad={() => setFileKind(id, "image")}
            // Only photos and PDFs are stored, so a file that is not a picture is a PDF.
            onError={() => setFileKind(id, "pdf")}
          />
        )}
      </a>
      {open && <FileViewer ids={ids} start={ids.indexOf(id)} name={name ?? t("slips.photo")} onClose={() => setOpen(false)} />}
    </>
  );
}

/**
 * Photos and PDFs already added, each with a remove button, and buttons to add more:
 * on a phone one opens the camera straight away, the other picks a photo from the gallery or a PDF from the files.
 */
export function PhotoPicker({
  ids,
  onChange,
  onBusy,
  max = 6,
  label,
  name,
  pdf = true,
}: {
  ids: string[];
  onChange: (ids: string[]) => void;
  /** Told while a photo is on its way, so the form can hold its save button. */
  onBusy?: (busy: boolean) => void;
  max?: number;
  /** What is being added, said to screen readers for the buttons; the slip-photo wording when left out. */
  label?: string;
  /** What each photo is, for its thumbnail. */
  name?: string;
  /** Whether a PDF may be chosen: yes for bills and papers, no for pictures of animals. */
  pdf?: boolean;
}) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const picker = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const hasCamera = useHasCamera();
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
      if (camera.current) camera.current.value = "";
    }
  };

  return (
    <div>
      {ids.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-2">
          {ids.map((id) => (
            <li key={id} className="relative">
              <PhotoThumb id={id} name={name} group={ids} />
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
      {/* The general picker comes first: it takes photos and PDFs alike. */}
      <input
        ref={picker}
        type="file"
        accept={pdf ? "image/*,application/pdf" : "image/*"}
        multiple
        hidden
        onChange={(e) => void add(e.target.files)}
      />
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void add(e.target.files)} />
      {ids.length < max &&
        (uploading ? (
          <Button variant="plain" disabled icon={<Camera className="size-6 shrink-0" aria-hidden />}>
            {t("files.sending")}
          </Button>
        ) : (
          <div role="group" aria-label={label ?? t("slips.addPhoto")} className={hasCamera ? "grid grid-cols-2 gap-2" : ""}>
            {hasCamera && (
              <Button
                variant="plain"
                className="!min-h-16 !px-2 !text-base"
                icon={<Camera className="size-6 shrink-0" aria-hidden />}
                onClick={() => camera.current?.click()}
              >
                {t("files.takePhoto")}
              </Button>
            )}
            <Button
              variant="plain"
              className={hasCamera ? "!min-h-16 !px-2 !text-base" : ""}
              icon={<Paperclip className="size-6 shrink-0" aria-hidden />}
              onClick={() => picker.current?.click()}
            >
              {pdf ? t("files.choose") : t("files.choosePhoto")}
            </Button>
          </div>
        ))}
      {error && (
        <div className="mt-2">
          <Notice>{error}</Notice>
        </div>
      )}
    </div>
  );
}

/** A row of stored photos and PDFs, for a screen that only shows them; a tap opens them full screen. */
export function PhotoRow({ ids, name }: { ids: string[]; name?: string }) {
  return (
    <ul className="flex flex-wrap gap-2">
      {ids.map((id) => (
        <li key={id}>
          <PhotoThumb id={id} name={name} group={ids} />
        </li>
      ))}
    </ul>
  );
}
