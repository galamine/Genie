/**
 * Attaches one file to a document row on the portal page. The portal uploads it itself, as if the operator had browsed for it.
 * Pure DOM, no chrome.* APIs: testable with Playwright. Success is only claimed once the portal shows a file name in the row.
 */
import type { FieldResult } from '../portals/types';
import { visibleDialog } from './fill-engine';

/** `passportNumber` is compared with the applicant shown on the page, so nobody gets another person's documents. */
export interface AttachRequest { id: string; label: string; name: string; dataUrl: string; passportNumber: string }

const MAX_BYTES = 512 * 1024; // the portal's limit
const plain = (s: string | null | undefined) => (s ?? '').replace(/\s/g, '').toUpperCase();

export async function attachFile(req: AttachRequest, { timeoutMs = 30_000 } = {}, doc: Document = document): Promise<FieldResult> {
  const reply = (outcome: FieldResult['outcome'], detail: string): FieldResult => ({ id: req.id, label: req.label, outcome, detail });
  const input = doc.getElementById(req.id) as HTMLInputElement | null;
  const row = input?.closest('tr');
  if (!input || !row) return reply('not_found', 'this document is not on the page');

  const summary = [...doc.querySelectorAll('.field-box .form-group span')].map((e) => plain(e.textContent)).filter(Boolean);
  if (summary.length && !summary.includes(plain(req.passportNumber))) return reply('rejected', `the portal page is not for passport ${req.passportNumber}`);

  // The upload may redraw the row, so it is looked up again each time.
  const shown = () => ((row.id && doc.getElementById(row.id)) || row).querySelector('.uploadedfilename')?.textContent?.trim() ?? '';
  if (shown()) return reply('skipped', `already has ${shown()}. To replace it, delete it in the portal first`);
  const open = visibleDialog(doc);
  if (open) return reply('rejected', `portal is showing “${open}”`);

  const blob = await (await fetch(req.dataUrl)).blob();
  if (blob.size > MAX_BYTES) return reply('rejected', 'larger than the portal allows (512 KB)');
  const files = new DataTransfer();
  files.items.add(new File([blob], req.name, { type: blob.type }));
  input.files = files.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));

  for (const end = Date.now() + timeoutMs; Date.now() < end;) {
    await new Promise((r) => setTimeout(r, 150));
    if (shown()) return reply('filled', shown());
    const dialog = visibleDialog(doc);
    if (dialog) return reply('rejected', `portal is showing “${dialog}”`);
  }
  return reply('rejected', 'the portal did not show the file: check the table');
}
