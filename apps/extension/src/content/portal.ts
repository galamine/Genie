/**
 * Content script on the portal page. Thin message bridge to the fill engine; all orchestration
 * (order, stop, reload handling) lives in the side panel so it survives page reloads.
 */
import { omanEvisa } from '../portals/oman-evisa';
import { attachFile, type AttachRequest } from './attach';
import { detectStep, fillField, missingIds, scanPage, visibleDialog, type FillRequest } from './fill-engine';

export type ContentMessage =
  | { type: 'genie:detect' }
  | { type: 'genie:fill'; field: FillRequest }
  | { type: 'genie:attach'; file: AttachRequest }
  | { type: 'genie:scan' };

declare global { interface Window { __genieLoaded?: boolean } }

if (!window.__genieLoaded) {
  window.__genieLoaded = true;
  chrome.runtime.onMessage.addListener((msg: ContentMessage, _sender, reply) => {
    if (msg.type === 'genie:detect') {
      const step = detectStep(omanEvisa.steps);
      const spec = omanEvisa.steps.find((s) => s.key === step);
      reply({ step, missing: spec ? missingIds([...spec.fields, ...(spec.docs ?? [])]) : [], dialog: visibleDialog(), url: location.href });
    } else if (msg.type === 'genie:fill') {
      reply(fillField(msg.field));
    } else if (msg.type === 'genie:attach') {
      attachFile(msg.file).then(reply, () => reply(null));
      return true; // the reply comes once the portal has uploaded the file
    } else if (msg.type === 'genie:scan') {
      reply(scanPage());
    }
    return false;
  });
}
