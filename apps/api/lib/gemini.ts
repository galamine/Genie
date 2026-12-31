/**
 * Vision extraction with Gemini (structured JSON output).
 * Images are passed inline and never stored. The model is set by GEMINI_MODEL (Flash tier by default).
 */
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();
const iso3 = z.string().regex(/^[A-Z]{3}$/).nullable();

export const RawExtractionSchema = z.object({
  images: z.array(z.object({
    index: z.number().int(),
    page_type: z.enum(['data_page', 'last_page', 'other']),
  })),
  data_page: z.object({
    surname: z.string().nullable(),
    given_names: z.string().nullable(),
    sex: z.enum(['M', 'F', 'X']).nullable(),
    date_of_birth: isoDate,
    place_of_birth: z.string().nullable(),
    country_of_birth_iso3: iso3,
    nationality_iso3: iso3,
    passport_number: z.string().nullable(),
    passport_type: z.string().nullable(),
    issuing_country_iso3: iso3,
    date_of_issue: isoDate,
    date_of_expiry: isoDate,
    place_of_issue: z.string().nullable(),
    mrz_line1: z.string().nullable(),
    mrz_line2: z.string().nullable(),
  }),
  last_page: z.object({
    mother_name: z.string().nullable(),
    father_name: z.string().nullable(),
    spouse_name: z.string().nullable(),
    address: z.string().nullable(),
  }),
  quality_issues: z.array(z.string()),
  /** For the visa portal's Arabic fields. Missing or null is fine: the operator can type it. */
  arabic: z.object({
    given_names: z.string().nullable(),
    surname: z.string().nullable(),
    place_of_birth: z.string().nullable(),
    place_of_issue: z.string().nullable(),
    mother_name: z.string().nullable(),
  }).nullish(),
});
export type RawExtraction = z.infer<typeof RawExtractionSchema>;

const PROMPT = `You are reading a passport from one or two photos of its pages: the data page (photo + MRZ) and, if there is
a second image, normally the last page (for Indian passports: father/legal guardian, mother, spouse, address).
The operator may have swapped them, so classify each image yourself.

Rules:
- Copy text exactly as printed, in UPPERCASE Latin letters. Do not translate or guess (except in "arabic", see below).
- "surname" is the printed Surname field. If the passport prints no surname (common in India), return null:
  do NOT move a given name into surname.
- Dates: convert printed dates (often DD/MM/YYYY) to YYYY-MM-DD.
- Countries: ISO 3166-1 alpha-3 codes (India = IND). country_of_birth_iso3: infer from place of birth
  (an Indian city or state means IND); null if unclear.
- passport_type: the printed Type code (usually P).
- mrz_line1 / mrz_line2: the two machine-readable lines at the bottom of the data page, exactly 44 characters
  each, using < for fillers. Read them character by character. null if not visible.
- If no image shows the last page, every last_page field is null.
- Any field you cannot read confidently: null. Never invent values.
- arabic: null for an Indian passport (nationality IND). For every other nationality, the same names and places in Arabic
  script. If the passport prints the name in Arabic, copy that; otherwise write how it sounds, with the usual Arabic
  spelling of common names and cities. Standard Arabic letters only: no vowel marks, digits or signs, and no Persian or
  Urdu letters. A value is null when its Latin field is null.
- quality_issues: short notes such as "glare over date of birth", "MRZ partly cut off". Empty array if none.`;

export interface ExtractUsage { tokensIn: number; tokensOut: number; model: string }

export async function extractWithGemini(
  images: { data: Buffer; mimeType: string }[],
  { careful = false, timeoutMs = 52_000 }: { careful?: boolean; timeoutMs?: number } = {},
): Promise<{ raw: RawExtraction; usage: ExtractUsage }> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new Error('GEMINI_API_KEY is not set');
  const model = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
  const ai = new GoogleGenAI({ apiKey, httpOptions: { timeout: timeoutMs } });

  const response = await ai.models.generateContent({
    model,
    contents: [{
      role: 'user',
      parts: [
        ...images.flatMap((img, i) => [
          { text: `Image ${i + 1}:` },
          { inlineData: { data: img.data.toString('base64'), mimeType: img.mimeType } },
        ]),
        { text: PROMPT },
      ],
    }],
    config: {
      responseMimeType: 'application/json',
      responseJsonSchema: z.toJSONSchema(RawExtractionSchema),
      temperature: 0,
      // Low thinking roughly halves the wait. The careful pass uses the model's default.
      ...(careful ? {} : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }),
    },
  });

  const text = response.text;
  if (!text) throw new Error('Gemini returned no content');
  const raw = RawExtractionSchema.parse(JSON.parse(text));
  return {
    raw,
    usage: {
      tokensIn: response.usageMetadata?.promptTokenCount ?? 0,
      tokensOut: response.usageMetadata?.candidatesTokenCount ?? 0,
      model,
    },
  };
}
