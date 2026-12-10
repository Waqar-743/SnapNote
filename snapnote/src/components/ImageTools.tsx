import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Crop, Pencil, RotateCcw, Save, X } from "lucide-react";
import { IconButton } from "./ui";

type Point = { x: number; y: number };
type Rect = Point & { width: number; height: number };
const MAX_DATA = 12_000_000;

export default function ImageTools({
  src,
  onSave,
  onClose,
}: {
  src: string;
  onSave: (data: string) => void;
  onClose: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const original = useRef<ImageData | null>(null);
  const start = useRef<Point | null>(null);
  const last = useRef<Point | null>(null);
  const [mode, setMode] = useState<"draw" | "crop">("draw");
  const [color, setColor] = useState("#c2410c");
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [cropRect, setCropRect] = useState<Rect | null>(null);
  const ctx = () => canvas.current?.getContext("2d") ?? null;
  const paint = (image: ImageData) => {
    const c = canvas.current;
    if (!c) return;
    c.width = image.width;
    c.height = image.height;
    ctx()?.putImageData(image, 0, 0);
    setCropRect(null);
  };

  useEffect(() => {
    const img = new Image();
    let cancelled = false;
    img.onload = () => {
      const c = canvas.current;
      const context = ctx();
      if (cancelled || !c || !context) return;
      // Very large images are scaled for responsive editing.
      const scale = Math.min(1, 4096 / Math.max(img.width, img.height));
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      context.drawImage(img, 0, 0, c.width, c.height);
      original.current = context.getImageData(0, 0, c.width, c.height);
      setReady(true);
    };
    img.onerror = () => setError("This image could not be opened.");
    img.src = src;
    return () => {
      cancelled = true;
    };
  }, [src]);

  const point = (e: PointerEvent<HTMLCanvasElement>): Point => {
    const c = e.currentTarget;
    const r = c.getBoundingClientRect();
    const clamp = (v: number, max: number) => Math.max(0, Math.min(max, v));
    return {
      x: clamp(((e.clientX - r.left) * c.width) / r.width, c.width),
      y: clamp(((e.clientY - r.top) * c.height) / r.height, c.height),
    };
  };
  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    const from = start.current;
    if (!from) return;
    const p = point(e);
    const context = ctx();
    if (mode === "crop")
      return setCropRect({
        x: Math.min(from.x, p.x),
        y: Math.min(from.y, p.y),
        width: Math.abs(p.x - from.x),
        height: Math.abs(p.y - from.y),
      });
    if (!context || !last.current) return;
    context.beginPath();
    context.strokeStyle = color;
    context.lineWidth = Math.max(3, e.currentTarget.width / 200);
    context.lineCap = "round";
    context.moveTo(last.current.x, last.current.y);
    context.lineTo(p.x, p.y);
    context.stroke();
    last.current = p;
  };
  const end = () => {
    start.current = null;
    last.current = null;
  };
  const applyCrop = () => {
    const r = cropRect;
    const context = ctx();
    if (!context || !r || r.width < 2 || r.height < 2) return;
    paint(
      context.getImageData(
        Math.floor(r.x),
        Math.floor(r.y),
        Math.floor(r.width),
        Math.floor(r.height),
      ),
    );
  };
  const save = () => {
    const data = canvas.current?.toDataURL("image/png");
    if (data && data.length > MAX_DATA)
      setError("The edited image exceeds the 8 MB limit. Crop it to a smaller size.");
    else if (data) onSave(data);
  };
  const c = canvas.current;
  const pct = (v: number, of = 1) => `${(v / of) * 100}%`;

  return (
    <div className="modal-backdrop">
      <section
        className="modal image-tools"
        role="dialog"
        aria-modal="true"
        aria-label="Edit image"
      >
        <header className="modal-heading">
          <div>
            <h2>Edit image</h2>
            <p>Saving creates a new clip and keeps the original.</p>
          </div>
          <IconButton autoFocus label="Close image editor" icon={X} size={18} onClick={onClose} />
        </header>
        <div className="image-tools-bar">
          <div className="segmented">
            <button
              type="button"
              className={mode === "draw" ? "on" : ""}
              onClick={() => {
                setMode("draw");
                setCropRect(null);
              }}
            >
              <Pencil size={14} /> Draw
            </button>
            <button
              type="button"
              className={mode === "crop" ? "on" : ""}
              onClick={() => setMode("crop")}
            >
              <Crop size={14} /> Crop
            </button>
          </div>
          <input
            type="color"
            aria-label="Annotation color"
            value={color}
            onChange={(e) => setColor(e.target.value)}
          />
          {cropRect && (
            <button type="button" className="button" onClick={applyCrop}>
              Apply crop
            </button>
          )}
          <button
            type="button"
            className="button ghost"
            onClick={() => original.current && paint(original.current)}
          >
            <RotateCcw size={14} /> Reset
          </button>
        </div>
        <div className="canvas-wrap">
          <div className="canvas-stage">
            <canvas
              ref={canvas}
              className={mode}
              aria-label="Image canvas: drag to draw or select a crop"
              onPointerDown={(e) => {
                if (!ready) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                start.current = last.current = point(e);
                if (mode === "crop") setCropRect(null);
              }}
              onPointerMove={move}
              onPointerUp={end}
              onPointerCancel={end}
            />
            {cropRect && c && (
              <div
                className="crop-selection"
                style={{
                  left: pct(cropRect.x, c.width),
                  top: pct(cropRect.y, c.height),
                  width: pct(cropRect.width, c.width),
                  height: pct(cropRect.height, c.height),
                }}
              />
            )}
          </div>
        </div>
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
        <p className="muted">
          Drag on the image to {mode === "draw" ? "annotate" : "select a crop"}. Images larger than
          4096 pixels are resized for editing.
        </p>
        <button type="button" disabled={!ready} className="button primary" onClick={save}>
          <Save size={15} /> Save as new clip
        </button>
      </section>
    </div>
  );
}
