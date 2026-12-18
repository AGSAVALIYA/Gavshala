import { GlobalWorkerOptions, getDocument, type PDFDocumentLoadingTask, type PDFDocumentProxy, type RenderTask } from "pdfjs-dist/legacy/build/pdf.mjs";
// The reader's helper runs in the background from the app's own files, so nothing comes from another site.
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { ZoomButtons, useTapSwipe } from "./Viewer";

GlobalWorkerOptions.workerSrc = workerUrl;

/** Enough for any bill or land paper; a longer file is downloaded instead. */
const MAX_PAGES = 40;
const MAX_ZOOM = 4;
/** A cheap phone runs out of memory on huge pictures, so no page is drawn bigger than this many pixels. */
const MAX_PIXELS = 4_000_000;

type Size = { w: number; h: number };

/**
 * A PDF drawn page by page with pdf.js, because phone browsers will not show a PDF inside the app.
 * Pages are drawn only when they come near the screen and let go when far away, to spare a cheap phone's memory.
 */
export default function PdfPages({ blob, onSwipe, failed }: { blob: Blob; onSwipe: (step: number) => void; failed: ReactNode }) {
  const { t } = useTranslation();
  const [doc, setDoc] = useState<{ pdf: PDFDocumentProxy; sizes: Size[]; loading: PDFDocumentLoadingTask } | null>(null);
  const [error, setError] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  const box = useRef<HTMLDivElement>(null);
  const pages = useRef<HTMLDivElement>(null);
  /** Where to keep the view after a zoom: a point of the content, and where on screen it was. */
  const anchor = useRef<{ x: number; y: number; sx: number; sy: number; ratio: number } | null>(null);
  const tapSwipe = useTapSwipe();

  useEffect(() => {
    let gone = false;
    void (async () => {
      try {
        const data = new Uint8Array(await blob.arrayBuffer());
        // Pages are drawn here on the page itself: bills are short, and it is one less helper to load.
        const loading = getDocument({ data, enableXfa: false, disableWorkerRendering: true });
        const pdf = await loading.promise;
        const count = Math.min(pdf.numPages, MAX_PAGES);
        const sizes: Size[] = [];
        for (let n = 1; n <= count; n++) {
          const vp = (await pdf.getPage(n)).getViewport({ scale: 1 });
          sizes.push({ w: vp.width, h: vp.height });
        }
        if (gone) void loading.destroy();
        else setDoc({ pdf, sizes, loading });
      } catch {
        if (!gone) setError(true);
      }
    })();
    return () => {
      gone = true;
    };
  }, [blob]);
  useEffect(() => () => void doc?.loading.destroy(), [doc]);

  // At zoom 1 the first page fits the screen: the full width on a phone, the full height on a wide computer screen.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setRoom({ w: el.clientWidth, h: el.clientHeight }));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  /** Zooms keeping the point on screen at (sx, sy) where it is. */
  const zoomAt = (next: number, sx?: number, sy?: number) => {
    const el = box.current;
    if (!el) return;
    const z = Math.min(Math.max(next, 1), MAX_ZOOM);
    const x = sx ?? el.clientWidth / 2;
    const y = sy ?? el.clientHeight / 2;
    anchor.current = { x: el.scrollLeft + x, y: el.scrollTop + y, sx: x, sy: y, ratio: z / zoom };
    setZoom(z);
  };
  useLayoutEffect(() => {
    const el = box.current;
    const a = anchor.current;
    if (!el || !a) return;
    anchor.current = null;
    el.scrollLeft = a.x * a.ratio - a.sx;
    el.scrollTop = a.y * a.ratio - a.sy;
  }, [zoom]);

  // Two fingers zoom the pages. Touch events are used so the browser can be stopped from zooming the whole app.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let pinch: { dist: number; x: number; y: number } | null = null;
    let ratio = 1;
    const spot = (e: TouchEvent) => {
      const [a, b] = [e.touches[0]!, e.touches[1]!];
      const r = el.getBoundingClientRect();
      return { dist: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x: (a.clientX + b.clientX) / 2 - r.left, y: (a.clientY + b.clientY) / 2 - r.top };
    };
    const onStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        pinch = spot(e);
        ratio = 1;
      }
    };
    const onMove = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      ratio = spot(e).dist / pinch.dist;
      // While the fingers move the drawn pages are only stretched; they are drawn sharp again when the fingers lift.
      if (pages.current) {
        pages.current.style.transformOrigin = `${el.scrollLeft + pinch.x}px ${el.scrollTop + pinch.y}px`;
        pages.current.style.transform = `scale(${ratio})`;
      }
    };
    const onEnd = (e: TouchEvent) => {
      if (!pinch || e.touches.length >= 2) return;
      if (pages.current) pages.current.style.transform = "";
      const { x, y } = pinch;
      pinch = null;
      if (Math.abs(ratio - 1) > 0.05) zoomRef.current(zoomNow.current * ratio, x, y);
    };
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onEnd);
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
  }, []);
  const zoomRef = useRef(zoomAt);
  zoomRef.current = zoomAt;
  const zoomNow = useRef(zoom);
  zoomNow.current = zoom;

  // One finger: a double tap zooms in or back out; a sideways swipe at normal size moves to the next file.
  const down = useRef<{ x: number; y: number; at: number; id: number } | null>(null);
  const onPointerDown = (e: PointerEvent) => {
    down.current = e.isPrimary ? { x: e.clientX, y: e.clientY, at: performance.now(), id: e.pointerId } : null;
  };
  const onPointerUp = (e: PointerEvent) => {
    const d = down.current;
    down.current = null;
    if (!d || d.id !== e.pointerId) return;
    const what = tapSwipe(d, { x: e.clientX, y: e.clientY, at: performance.now() });
    if (what === "double") {
      const r = box.current!.getBoundingClientRect();
      zoomAt(zoom > 1 ? 1 : 2, e.clientX - r.left, e.clientY - r.top);
    } else if (zoom === 1 && (what === "next" || what === "prev")) onSwipe(what === "next" ? 1 : -1);
  };

  if (error) return <>{failed}</>;
  const first = doc?.sizes[0];
  const fit = first ? Math.min(room.w - 16, ((room.h - 16) * first.w) / first.h) : room.w - 16;
  const pageWidth = Math.max(0, fit) * zoom;
  return (
    <div className="absolute inset-0">
      <div
        ref={box}
        data-testid="file-viewer-pdf"
        className="absolute inset-0 overflow-auto overscroll-contain"
        // At normal size only up-down scrolling is the browser's, so a sideways swipe reaches the app.
        style={{ touchAction: zoom > 1 ? "pan-x pan-y" : "pan-y" }}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (down.current = null)}
      >
        {!doc ? (
          <p className="flex h-full items-center justify-center text-lg text-white/80">{t("files.loading")}</p>
        ) : (
          <div ref={pages} className="flex w-max min-w-full flex-col items-center gap-3 p-2">
            {doc.sizes.map((size, i) => (
              <Page key={i} pdf={doc.pdf} n={i + 1} size={size} width={pageWidth} root={box} />
            ))}
            {doc.pdf.numPages > MAX_PAGES && (
              <p className="max-w-sm p-4 text-center text-white/80">{t("files.morePages", { count: MAX_PAGES })}</p>
            )}
          </div>
        )}
      </div>
      <ZoomButtons zoom={zoom} onZoom={(z) => zoomAt(z)} max={MAX_ZOOM} />
    </div>
  );
}

/** One page: drawn when it comes near the screen, at the sharpness the screen can show. */
function Page({ pdf, n, size, width, root }: { pdf: PDFDocumentProxy; n: number; size: Size; width: number; root: RefObject<HTMLDivElement | null> }) {
  const { t } = useTranslation();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(n <= 2);
  const height = width > 0 ? (width * size.h) / size.w : 0;

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const watch = new IntersectionObserver(([entry]) => setNear(!!entry?.isIntersecting), {
      root: root.current,
      rootMargin: "150% 0px",
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [root]);

  useEffect(() => {
    const el = canvas.current;
    if (!el || width <= 0) return;
    if (!near) {
      // Far from the screen: give the memory back.
      el.width = 0;
      el.height = 0;
      return;
    }
    let task: RenderTask | null = null;
    let gone = false;
    // Wait a moment, so a quick run of zoom steps draws the page once, not at every step.
    const timer = setTimeout(async () => {
      try {
        const page = await pdf.getPage(n);
        if (gone) return;
        const fit = width / size.w;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const sharp = Math.min(fit * dpr, Math.sqrt(MAX_PIXELS / (size.w * size.h)));
        const viewport = page.getViewport({ scale: sharp });
        delete el.dataset.drawn;
        el.width = Math.floor(viewport.width);
        el.height = Math.floor(viewport.height);
        task = page.render({ canvas: el, viewport });
        await task.promise;
        el.dataset.drawn = "1";
      } catch {
        // A page whose drawing was stopped by a newer zoom; the newer drawing takes over.
      }
    }, 80);
    return () => {
      gone = true;
      clearTimeout(timer);
      task?.cancel();
    };
  }, [pdf, n, size, width, near]);

  return (
    <canvas
      ref={canvas}
      role="img"
      aria-label={t("files.page", { n })}
      className="block bg-white shadow-lg"
      style={{ width, height }}
    />
  );
}
