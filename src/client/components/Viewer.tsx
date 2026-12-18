import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Download, Minus, Plus, X } from "lucide-react";
import { Suspense, lazy, useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

// The PDF reader (pdf.js) is big, so it is only fetched the first time someone opens a PDF.
const PdfPages = lazy(() => import("./PdfPages"));

/** What each stored file turned out to be, so a PDF shows its own tile without being fetched again. */
const kinds = new Map<string, "image" | "pdf">();
const kindListeners = new Set<() => void>();
export const fileKind = (id: string) => kinds.get(id);
export function setFileKind(id: string, kind: "image" | "pdf") {
  if (kinds.get(id) === kind) return;
  kinds.set(id, kind);
  for (const tell of kindListeners) tell();
}
/** Re-renders a thumbnail when the viewer finds out what its file is. */
export function useFileKind(id: string) {
  const [, bump] = useState(0);
  useEffect(() => {
    const tell = () => bump((n) => n + 1);
    kindListeners.add(tell);
    return () => void kindListeners.delete(tell);
  }, []);
  return kinds.get(id);
}

export const fileUrl = (id: string) => `/api/files/${id}`;

type Loaded = { blob: Blob; kind: "image" | "pdf" };

/** One stored file, fetched once and kept while the viewer is open. */
function useStoredFile(id: string) {
  return useQuery({
    queryKey: ["file", id],
    queryFn: async (): Promise<Loaded> => {
      const res = await fetch(fileUrl(id), { credentials: "same-origin" });
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      const kind = blob.type === "application/pdf" ? "pdf" : "image";
      setFileKind(id, kind);
      return { blob, kind };
    },
    staleTime: Infinity,
    gcTime: 60_000,
    retry: 1,
  });
}

/**
 * Bills, payment screenshots and papers, full screen inside the app: photos can be pinched, double-tapped and
 * dragged; PDFs are drawn page by page (phones cannot show a PDF inside a page by themselves).
 * Swipe or the arrows move between the files of one record. The phone's back button closes it.
 */
export function FileViewer({ ids, start, name, onClose }: { ids: string[]; start: number; name?: string; onClose: () => void }) {
  const { t } = useTranslation();
  const [at, setAt] = useState(Math.min(Math.max(start, 0), ids.length - 1));
  const id = ids[at]!;
  const file = useStoredFile(id);
  const many = ids.length > 1;
  const go = useCallback((step: number) => setAt((i) => Math.min(Math.max(i + step, 0), ids.length - 1)), [ids.length]);
  const closeButton = useRef<HTMLButtonElement>(null);

  // Back closes the viewer instead of leaving the screen: an extra history step is added while it is open.
  const closing = useRef(false);
  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    if ((history.state as { fileViewer?: boolean } | null)?.fileViewer) history.back();
    else onClose();
  }, [onClose]);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    // Only once, even when React runs this twice while developing.
    if (!(history.state as { fileViewer?: boolean } | null)?.fileViewer) {
      history.pushState({ ...(history.state as object), fileViewer: true }, "");
    }
    const onPop = () => onClose();
    window.addEventListener("popstate", onPop);
    const scroll = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButton.current?.focus();
    return () => {
      window.removeEventListener("popstate", onPop);
      document.body.style.overflow = scroll;
      opener?.focus?.();
    };
    // Runs once per opening; onClose only hides the viewer.
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      else if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close, go]);

  const ext = file.data?.kind === "pdf" ? "pdf" : (file.data?.blob.type.split("/")[1] ?? "jpg").replace("jpeg", "jpg");
  const title = name ?? t("files.viewer");

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid="file-viewer"
      className="fixed inset-0 z-[2000] flex flex-col bg-neutral-950 text-white"
      // Above everything, the map's controls too (they sit at 1000). It is drawn over the page but belongs to the
      // record's screen, so its clicks must not reach a link or form there.
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex min-h-16 items-center gap-2 px-3" style={{ paddingTop: "env(safe-area-inset-top)" }}>
        <p className="min-w-0 flex-1 truncate text-lg font-semibold">
          {title}
          {many && (
            <span className="ms-2 font-normal text-white/75" data-testid="file-viewer-count">
              {at + 1} / {ids.length}
            </span>
          )}
        </p>
        <a
          href={fileUrl(id)}
          download={`${title}-${at + 1}.${ext}`}
          aria-label={t("files.download")}
          title={t("files.download")}
          className="flex size-12 items-center justify-center rounded-full bg-white/10"
        >
          <Download className="size-6" aria-hidden />
        </a>
        <button
          ref={closeButton}
          type="button"
          onClick={close}
          aria-label={t("files.close")}
          title={t("files.close")}
          className="flex size-12 items-center justify-center rounded-full bg-white/15"
        >
          <X className="size-7" aria-hidden />
        </button>
      </div>

      <div className="relative min-h-0 flex-1">
        {file.isPending ? (
          <p className="flex h-full items-center justify-center text-lg text-white/80">{t("files.loading")}</p>
        ) : file.isError ? (
          <Failed id={id} title={title} />
        ) : file.data.kind === "pdf" ? (
          <Suspense fallback={<p className="flex h-full items-center justify-center text-lg text-white/80">{t("files.loading")}</p>}>
            <PdfPages key={id} blob={file.data.blob} onSwipe={go} failed={<Failed id={id} title={title} />} />
          </Suspense>
        ) : (
          <ImageStage key={id} blob={file.data.blob} onSwipe={go} />
        )}
        {many && at > 0 && (
          <button
            type="button"
            onClick={() => go(-1)}
            aria-label={t("files.prev")}
            className="absolute start-2 top-1/2 flex size-12 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 ring-1 ring-white/30"
          >
            <ChevronLeft className="size-8" aria-hidden />
          </button>
        )}
        {many && at < ids.length - 1 && (
          <button
            type="button"
            onClick={() => go(1)}
            aria-label={t("files.next")}
            className="absolute end-2 top-1/2 flex size-12 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 ring-1 ring-white/30"
          >
            <ChevronRight className="size-8" aria-hidden />
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
}

function Failed({ id, title }: { id: string; title: string }) {
  const { t } = useTranslation();
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="text-lg">{t("files.failed")}</p>
      <a href={fileUrl(id)} download={title} className="flex min-h-12 items-center gap-2 rounded-2xl bg-white px-5 font-semibold text-ink">
        <Download className="size-5" aria-hidden />
        {t("files.download")}
      </a>
    </div>
  );
}

const MAX_ZOOM = 5;
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
type Point = { x: number; y: number };

/** Zoom buttons, for a mouse, or for anyone who finds pinching hard. */
export function ZoomButtons({ zoom, onZoom, max = MAX_ZOOM }: { zoom: number; onZoom: (z: number) => void; max?: number }) {
  const { t } = useTranslation();
  const button = "flex size-12 items-center justify-center rounded-full bg-black/60 ring-1 ring-white/30 disabled:opacity-40";
  return (
    // A press on a button is not the start of a drag or swipe of the photo behind it.
    <div
      className="pointer-events-none absolute bottom-3 end-3 flex gap-2"
      style={{ marginBottom: "env(safe-area-inset-bottom)" }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <button type="button" className={`pointer-events-auto ${button}`} disabled={zoom <= 1} onClick={() => onZoom(Math.max(1, zoom / 1.5))} aria-label={t("files.zoomOut")}>
        <Minus className="size-6" aria-hidden />
      </button>
      <button type="button" className={`pointer-events-auto ${button}`} disabled={zoom >= max} onClick={() => onZoom(Math.min(max, zoom * 1.5))} aria-label={t("files.zoomIn")}>
        <Plus className="size-6" aria-hidden />
      </button>
    </div>
  );
}

/**
 * Tells a double tap (zoom) and a sideways swipe (next or previous file) apart from other touches.
 * Returns what a finished one-finger touch was.
 */
export function useTapSwipe() {
  const lastTap = useRef<{ at: number; p: Point } | null>(null);
  return (down: Point & { at: number }, up: Point & { at: number }): "double" | "next" | "prev" | null => {
    const dx = up.x - down.x;
    const dy = up.y - down.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) return dx < 0 ? "next" : "prev";
    if (Math.hypot(dx, dy) > 12 || up.at - down.at > 350) return null;
    const before = lastTap.current;
    if (before && up.at - before.at < 350 && Math.hypot(up.x - before.p.x, up.y - before.p.y) < 40) {
      lastTap.current = null;
      return "double";
    }
    lastTap.current = { at: up.at, p: up };
    return null;
  };
}

/** A photo that can be pinched, double-tapped or wheeled bigger, dragged around, and swiped away. */
function ImageStage({ blob, onSwipe }: { blob: Blob; onSwipe: (step: number) => void }) {
  // Made and let go inside one effect, so React's double run while developing never leaves a dead link.
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const made = URL.createObjectURL(blob);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [blob]);
  const { t } = useTranslation();
  const stage = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const [view, setView] = useState({ s: 1, x: 0, y: 0 });
  const now = useRef(view);
  now.current = view;
  const [dragging, setDragging] = useState(false);
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<{ s: number; x: number; y: number; dist: number; mid: Point; down: Point & { at: number } } | null>(null);
  const tapSwipe = useTapSwipe();

  /** A point on the screen, measured from the middle of the stage. */
  const local = (e: { clientX: number; clientY: number }): Point => {
    const r = stage.current!.getBoundingClientRect();
    return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 };
  };
  /** Keeps a zoomed photo from being dragged off the screen. */
  const fit = (s: number, x: number, y: number) => {
    const box = stage.current?.getBoundingClientRect();
    const w = img.current?.offsetWidth ?? 0;
    const h = img.current?.offsetHeight ?? 0;
    const mx = Math.max(0, (s * w - (box?.width ?? 0)) / 2);
    const my = Math.max(0, (s * h - (box?.height ?? 0)) / 2);
    return { s, x: clamp(x, -mx, mx), y: clamp(y, -my, my) };
  };
  /** Zooms to `s` keeping the point `at` (from the middle) where it is. */
  const zoomTo = (s: number, at: Point = { x: 0, y: 0 }, from = view) => {
    const next = clamp(s, 1, MAX_ZOOM);
    setView(fit(next, at.x - (next * (at.x - from.x)) / from.s, at.y - (next * (at.y - from.y)) / from.s));
  };

  const start = (v: typeof view) => {
    const pts = [...pointers.current.values()];
    const [a, b] = pts;
    const mid = b ? { x: (a!.x + b.x) / 2, y: (a!.y + b.y) / 2 } : a!;
    gesture.current = {
      ...v,
      dist: b ? Math.hypot(a!.x - b.x, a!.y - b.y) : 0,
      mid,
      down: { ...mid, at: performance.now() },
    };
  };
  const onDown = (e: ReactPointerEvent) => {
    stage.current?.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, local(e));
    setDragging(true);
    start(now.current);
  };
  const onMove = (e: ReactPointerEvent) => {
    if (!pointers.current.has(e.pointerId) || !gesture.current) return;
    pointers.current.set(e.pointerId, local(e));
    const g = gesture.current;
    const [a, b] = [...pointers.current.values()];
    if (b && g.dist > 0) {
      const mid = { x: (a!.x + b.x) / 2, y: (a!.y + b.y) / 2 };
      const s = clamp((g.s * Math.hypot(a!.x - b.x, a!.y - b.y)) / g.dist, 1, MAX_ZOOM);
      setView(fit(s, mid.x - (s * (g.mid.x - g.x)) / g.s, mid.y - (s * (g.mid.y - g.y)) / g.s));
    } else if (a) {
      // Zoomed in: drag the photo around. Not zoomed: it follows the finger a little, to show a swipe.
      if (g.s > 1) setView(fit(g.s, g.x + a.x - g.mid.x, g.y + a.y - g.mid.y));
      else setView({ s: 1, x: (a.x - g.mid.x) * 0.6, y: 0 });
    }
  };
  const onUp = (e: ReactPointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    const wasPinch = pointers.current.size > 1;
    const end = { ...local(e), at: performance.now() };
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (pointers.current.size > 0) {
      // One finger of a pinch lifted: the other one carries on dragging.
      start(now.current);
      return;
    }
    setDragging(false);
    gesture.current = null;
    if (!g || wasPinch || e.type === "pointercancel") return;
    const what = tapSwipe(g.down, end);
    if (g.s <= 1 && (what === "next" || what === "prev")) {
      setView({ s: 1, x: 0, y: 0 });
      onSwipe(what === "next" ? 1 : -1);
    } else if (what === "double") {
      if (view.s > 1) setView({ s: 1, x: 0, y: 0 });
      else zoomTo(2.5, end, { s: 1, x: 0, y: 0 });
    } else if (g.s <= 1) setView({ s: 1, x: 0, y: 0 });
  };

  // A mouse wheel zooms where the pointer is; the page behind must not scroll.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setView((v) => {
        const at = local(e);
        const s = clamp(v.s * (e.deltaY < 0 ? 1.2 : 1 / 1.2), 1, MAX_ZOOM);
        return fit(s, at.x - (s * (at.x - v.x)) / v.s, at.y - (s * (at.y - v.y)) / v.s);
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
    // fit and local only read refs.
  }, []);

  return (
    <div
      ref={stage}
      className="absolute inset-0 flex select-none items-center justify-center overflow-hidden"
      style={{ touchAction: "none" }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    >
      <img
        ref={img}
        src={url ?? undefined}
        alt=""
        draggable={false}
        data-testid="file-viewer-image"
        data-zoom={view.s.toFixed(2)}
        className="max-h-full max-w-full object-contain"
        style={{
          transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})`,
          transition: dragging ? "none" : "transform 160ms ease-out",
        }}
      />
      <p className="pointer-events-none absolute bottom-4 start-3 max-w-[55%] text-sm text-white/70" style={{ marginBottom: "env(safe-area-inset-bottom)" }}>
        {view.s === 1 ? t("files.hint") : null}
      </p>
      <ZoomButtons zoom={view.s} onZoom={(s) => zoomTo(s)} />
    </div>
  );
}
