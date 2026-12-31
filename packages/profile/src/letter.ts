import { z } from 'zod';

const part = z.number().min(0).max(1);
/** Where a value goes, as parts of the image's width and height: x is the right end of the text, y its middle. */
const spot = z.object({ x: part, y: part }).strict();

/** A company's sponsor letter: a signed page with four blanks. */
export const LetterLayoutSchema = z.object({
  name: spot, nationality: spot, passportNumber: spot, dateOfBirth: spot,
  /** Text height, as a part of the image's height. */
  size: z.number().min(0.005).max(0.05),
  /** Text never goes further left than this; a long name gets smaller instead. */
  left: part,
}).strict().refine((l) => [l.name, l.nationality, l.passportNumber, l.dateOfBirth].every((s) => s.x > l.left), 'Every value must start to the right of the left limit');
export type LetterLayout = z.infer<typeof LetterLayoutSchema>;
export interface LetterTemplate { image: string; layout: LetterLayout }
