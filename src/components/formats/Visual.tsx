/** The `sketch` and `photos` answer components. */
"use client";

import { useEffect, useRef, useState } from "react";
import { downscaleImage } from "@/lib/image";
import { FieldLabel, RadioPills, inputClass, smallButtonClass, type AnswerFieldProps, type AnswerFormatFor } from "../ui";

/**
 * The `sketch` control: a starting shape, a freehand canvas (0..100 square),
 * and a caption for those who describe instead of draw.
 * @precondition `value.kind === "sketch"` (enforced by `AnswerField`).
 */
export function SketchAnswer({
  format,
  value,
  onChange,
  idPrefix,
}: AnswerFieldProps<"sketch"> & { format: AnswerFormatFor<"sketch"> }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef<[number, number][] | null>(null);

  // Redraw every stroke (0..100 square) onto the 400x300 canvas.
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = "#2f5d34";
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const stroke of value.strokes) {
      if (stroke.length === 0) continue;
      ctx.beginPath();
      stroke.forEach(([x, y], i) => {
        const px = (x / 100) * canvas.width;
        const py = (y / 100) * canvas.height;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
    }
  }, [value.strokes]);

  const emit = (next: Partial<typeof value>) => onChange({ ...value, ...next });

  const toSquare = (e: React.PointerEvent) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const x = Math.min(100, Math.max(0, ((e.clientX - rect.left) / rect.width) * 100));
    const y = Math.min(100, Math.max(0, ((e.clientY - rect.top) / rect.height) * 100));
    return [Math.round(x * 10) / 10, Math.round(y * 10) / 10] as [number, number];
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const point = toSquare(e);
    if (!point) return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drawing.current = [point];
    emit({ strokes: [...value.strokes, [point]] });
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drawing.current) return;
    const point = toSquare(e);
    if (!point) return;
    drawing.current = [...drawing.current, point];
    const strokes = [...value.strokes];
    strokes[strokes.length - 1] = drawing.current;
    emit({ strokes });
  };
  const onPointerUp = () => {
    drawing.current = null;
  };

  const clear = () => emit({ strokes: [] });

  return (
    <div className="flex flex-col gap-3">
      <fieldset className="flex min-w-0 flex-col gap-1.5">
        <legend className="font-display text-sm font-medium">Starting shape</legend>
        <RadioPills
          name={`${idPrefix}-shape`}
          groupLabel="Starting shape"
          selected={value.shape}
          onSelect={(shape) => emit({ shape })}
          options={format.shapes.map((shape) => ({
            value: shape,
            label: <span className="[overflow-wrap:anywhere]">{shape}</span>,
            inputId: `${idPrefix}-shape-${shape.replace(/[^a-zA-Z0-9]+/g, "-")}`,
            ariaLabel: shape,
          }))}
        />
      </fieldset>

      <canvas
        ref={canvasRef}
        width={400}
        height={300}
        role="img"
        aria-label="Sketch canvas. Draw with mouse or touch, or describe the drawing in the caption below."
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="w-full max-w-full touch-none rounded-[4px] border border-border bg-surface"
        style={{ aspectRatio: "4 / 3" }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={clear} className={smallButtonClass}>
          Clear sketch
        </button>
        <span className="text-sm text-muted">or skip drawing and describe it below</span>
      </div>
      <div className="flex min-w-0 flex-col gap-1.5">
        <FieldLabel htmlFor={`${idPrefix}-caption`}>Caption</FieldLabel>
        <textarea
          id={`${idPrefix}-caption`}
          rows={2}
          value={value.caption}
          onChange={(e) => emit({ caption: e.target.value })}
          className={inputClass}
        />
      </div>
    </div>
  );
}

type PhotoItem = { caption: string; image?: string };
type FileError = { name: string; message: string };

/**
 * The `photos` control: files downscaled on-device, a caption per photo,
 * and a described-photo slot for photos without a file.
 * @precondition `value.kind === "photos"` (enforced by `AnswerField`).
 * @postcondition every file the user picked either appends one item (to the
 *   latest items, never a stale snapshot) or shows its own error line.
 */
export function PhotosAnswer({
  format,
  value,
  onChange,
  idPrefix,
}: AnswerFieldProps<"photos"> & { format: AnswerFormatFor<"photos"> }) {
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<readonly FileError[]>([]);
  // The latest items as the parent holds them; edits/removals made while a
  // downscale is in flight land here first, so appending cannot undo them.
  const itemsRef = useRef(value.items);
  itemsRef.current = value.items;
  const fileId = `${idPrefix}-files`;

  const setItems = (next: PhotoItem[]) => onChange({ kind: "photos", items: next });

  const onFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusy(true);
    for (const file of Array.from(files)) {
      try {
        const image = await downscaleImage(file);
        const next = [...itemsRef.current, { caption: "", image }];
        itemsRef.current = next;
        setItems(next);
      } catch (err) {
        setErrors((current) => [
          ...current,
          { name: file.name, message: err instanceof Error && err.message ? err.message : "Could not read this image." },
        ]);
      }
    }
    setBusy(false);
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">
        Add up to {format.max} photos, caption at least {format.min}. Photos are shrunk on this device.
      </p>
      <div className="flex min-w-0 flex-col gap-1.5">
        <FieldLabel htmlFor={fileId}>Add photos</FieldLabel>
        <input
          id={fileId}
          type="file"
          accept="image/*"
          multiple
          disabled={busy}
          onChange={(e) => void onFiles(e.target.files)}
          className="min-h-11 w-full min-w-0 text-base file:mr-3 file:min-h-11 file:rounded-[4px] file:border file:border-border file:bg-surface file:px-3 file:font-display file:text-sm file:text-fg focus-visible:outline-2 focus-visible:outline-accent"
        />
        {busy && <span className="text-sm text-muted">Shrinking photos…</span>}
        {errors.map((error, i) => (
          <p key={i} role="alert" className="enter-item text-sm text-danger">
            {error.name}: {error.message}
          </p>
        ))}
      </div>
      <button
        type="button"
        onClick={() => setItems([...value.items, { caption: "" }])}
        aria-label="Add a described photo without an image file"
        className={`${smallButtonClass} self-start`}
      >
        Add a described photo
      </button>
      <ol className="flex flex-col gap-4">
        {value.items.map((item, i) => {
          const captionId = `${idPrefix}-photo-${i}-caption`;
          return (
            <li key={i} className="enter-item flex min-w-0 flex-col gap-2 border-t border-border py-4 first:border-t-0 first:pt-0">
              {item.image && (
                // eslint-disable-next-line @next/next/no-img-element -- user-provided data URL, not an optimised asset
                <img src={item.image} alt="" className="max-h-48 w-auto max-w-full rounded-[4px] object-contain" />
              )}
              <div className="flex min-w-0 flex-col gap-1.5">
                <FieldLabel htmlFor={captionId}>Caption for photo {i + 1}</FieldLabel>
                <input
                  id={captionId}
                  type="text"
                  value={item.caption}
                  onChange={(e) =>
                    setItems(value.items.map((v, j) => (j === i ? { ...v, caption: e.target.value } : v)))
                  }
                  className={inputClass}
                />
              </div>
              <button
                type="button"
                aria-label={`Remove photo ${i + 1}`}
                onClick={() => setItems(value.items.filter((_, j) => j !== i))}
                className={`${smallButtonClass} self-start`}
              >
                Remove photo
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
