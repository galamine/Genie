/** The company's signed sponsor letter with the applicant's four details written into its blanks. */
import { isoToDmy, type LetterTemplate, type Profile } from '@genie/profile';
import { COUNTRY_AR } from '../portals/country-ar';

export interface LetterValues { name: string; nationality: string; passportNumber: string; dateOfBirth: string }

/** As on the passport, except nationality, which is in Arabic. '' = not available. */
export function letterValues(p: Profile): LetterValues {
  const given = p.givenNames ?? '', family = p.surname ?? '';
  return {
    // A passport without a surname may have its given names repeated as Family Name: the letter says them once.
    name: given === family ? given : [given, family].filter(Boolean).join(' '),
    nationality: COUNTRY_AR[p.nationality ?? ''] ?? '',
    passportNumber: p.passportNumber ?? '',
    dateOfBirth: isoToDmy(p.dateOfBirth),
  };
}

/** What an approval covers. Any change to the details or the letter needs a new look. */
export const letterKey = (t: LetterTemplate, v: LetterValues) => JSON.stringify([v, t.layout, t.image.length]);

const WIDTH = 1240; // A4 at 150 dpi
const MAX_BYTES = 480 * 1024; // the portal allows 512 KB

export async function renderLetter({ image, layout }: LetterTemplate, values: LetterValues): Promise<string> {
  const scan = await createImageBitmap(await (await fetch(image)).blob());
  const w = WIDTH, h = Math.round((scan.height / scan.width) * w);
  const canvas = new OffscreenCanvas(w, h);
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  g.imageSmoothingQuality = 'high';
  g.drawImage(scan, 0, 0, w, h);
  scan.close();
  g.fillStyle = '#111'; g.textAlign = 'right'; g.textBaseline = 'middle';
  for (const key of ['name', 'nationality', 'passportNumber', 'dateOfBirth'] as const) {
    const { x, y } = layout[key], room = (x - layout.left) * w;
    let size = layout.size * h;
    const font = () => { g.font = `600 ${size}px Arial, sans-serif`; };
    font();
    const wide = g.measureText(values[key]).width;
    if (wide > room) { size *= room / wide; font(); }
    g.direction = key === 'nationality' ? 'rtl' : 'ltr';
    g.fillText(values[key], x * w, y * h);
  }
  let blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
  for (const quality of [0.8, 0.7, 0.55, 0.4]) {
    if (blob.size <= MAX_BYTES) break;
    blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
  }
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
