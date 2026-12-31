/** Draws the sponsor letter. The portal's editor and the extension both use this, so what an admin places is what gets attached. */
import type { LetterLayout } from './letter.js';

export const LETTER_FIELDS = ['name', 'nationality', 'passportNumber', 'dateOfBirth'] as const;
export type LetterField = (typeof LETTER_FIELDS)[number];
export type LetterValues = Record<LetterField, string>;

export const LETTER_WIDTH = 1240; // A4 at 150 dpi

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Fills the whole canvas. Returns how wide each value came out, as a part of the image's width. */
export function drawLetter(g: Context, scan: CanvasImageSource, layout: LetterLayout, values: LetterValues): LetterWidths {
  const { width: w, height: h } = g.canvas;
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(scan, 0, 0, w, h);
  g.fillStyle = '#111'; g.textAlign = 'right'; g.textBaseline = 'middle';
  const widths = {} as LetterWidths;
  for (const key of LETTER_FIELDS) {
    const { x, y } = layout[key], room = (x - layout.left) * w;
    let size = layout.size * h;
    const font = () => { g.font = `600 ${size}px Arial, sans-serif`; };
    font();
    const wide = g.measureText(values[key]).width;
    if (wide > room) { size *= room / wide; font(); }
    g.direction = key === 'nationality' ? 'rtl' : 'ltr';
    g.fillText(values[key], x * w, y * h);
    widths[key] = Math.min(wide, room) / w;
  }
  return widths;
}
export type LetterWidths = Record<LetterField, number>;
