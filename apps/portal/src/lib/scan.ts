/** Turns the file an admin picks into one image of the letter, small enough to store. Everything happens in the browser. */

// The extension draws letters 1240 wide. A little more keeps the print sharp.
const WIDTH = 1500, MAX_HEIGHT = 3000, MAX_CHARS = 1_600_000, MAX_FILE = 25 * 1024 * 1024;
/** Below this the letter will look blurred. */
export const SHARP_WIDTH = 900;
export const MAX_PAGES = 12;

export interface Scan { image: string; width: number }
export interface Pages { total: number; thumbs: string[]; open: (page: number) => Promise<Scan>; close: () => void }

function canvasOf(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width)); canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

/** A JPG, with less quality only if it is still too large to send. */
function toScan(canvas: HTMLCanvasElement, width: number): Scan {
  let image = '';
  for (const quality of [0.9, 0.8, 0.65, 0.5]) {
    image = canvas.toDataURL('image/jpeg', quality);
    if (image.length <= MAX_CHARS) break;
  }
  return { image, width };
}

async function readImage(file: File): Promise<Scan> {
  const image = await createImageBitmap(file).catch(() => { throw new Error('This image could not be opened. Use a JPG, PNG or PDF.'); });
  const scale = Math.min(1, WIDTH / image.width, MAX_HEIGHT / image.height), width = image.width;
  const canvas = canvasOf(image.width * scale, image.height * scale), g = canvas.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height); // a PNG may have a clear background
  g.imageSmoothingQuality = 'high';
  g.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return toScan(canvas, width);
}

/** The PDF reader is large, so it is only loaded when someone picks a PDF. */
async function readPdf(file: File): Promise<Pages> {
  const [pdf, { default: PdfWorker }] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?worker')]);
  const port = new PdfWorker(), worker = pdf.PDFWorker.create({ port, verbosity: pdf.VerbosityLevel.ERRORS });
  const files = new URL('/pdf/', location.origin).href;
  // useWasm and disableFontFace: the content security policy allows neither WebAssembly nor fonts made on the page.
  const task = pdf.getDocument({
    data: new Uint8Array(await file.arrayBuffer()), worker, useWasm: false, disableFontFace: true, useSystemFonts: false,
    wasmUrl: `${files}wasm/`, standardFontDataUrl: `${files}standard_fonts/`, cMapUrl: `${files}cmaps/`, cMapPacked: true, verbosity: pdf.VerbosityLevel.ERRORS,
  });
  const close = () => { void task.destroy().catch(() => {}).finally(() => { worker.destroy(); port.terminate(); }); };
  try {
    const doc = await task.promise;
    const draw = async (n: number, width: number, maxHeight: number) => {
      const page = await doc.getPage(n), full = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(width / full.width, maxHeight / full.height) });
      const canvas = canvasOf(viewport.width, viewport.height);
      await page.render({ canvas, viewport }).promise;
      return canvas;
    };
    const thumbs: string[] = [];
    if (doc.numPages > 1) for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES); n++) thumbs.push((await draw(n, 260, 400)).toDataURL('image/jpeg', 0.8));
    return { total: doc.numPages, thumbs, open: async (n) => toScan(await draw(n, WIDTH, MAX_HEIGHT), WIDTH), close };
  } catch (e) {
    close();
    throw new Error((e as Error).name === 'PasswordException' ? 'This PDF is locked with a password. Save a copy without one, then add it again.' : 'This PDF could not be opened. The file may be damaged.');
  }
}

/** One scan, or the pages to choose from when a PDF has more than one. */
export async function readLetter(file: File): Promise<Scan | Pages> {
  if (file.size > MAX_FILE) throw new Error('This file is larger than 25 MB. Use a smaller one.');
  if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
    if (!/^image\/(jpeg|png)$/.test(file.type)) throw new Error('This file type is not supported. Use a JPG, PNG or PDF.');
    return readImage(file);
  }
  const pages = await readPdf(file);
  if (pages.total > 1) return pages;
  try { return await pages.open(1); } finally { pages.close(); }
}
