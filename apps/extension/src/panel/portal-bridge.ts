/**
 * Panel ↔ portal tab. The fill loop runs HERE (not in the page), one field per message, so a portal
 * reload mid-fill just stops the loop with a clear message, and Fill can be re-run safely (it overwrites).
 */
import type { FillRequest } from '../content/fill-engine';
import type { ContentMessage } from '../content/portal';
import type { FieldResult, FillSource, PortalAdapter, StepSpec } from '../portals/types';

export interface Detection { tabId: number; step: string | null; missing: string[]; dialog: string | null; onPortal: boolean }

export async function activePortalTab(adapter: PortalAdapter): Promise<chrome.tabs.Tab | null> {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab?.id && tab.url && adapter.hostMatch(tab.url) ? tab : null;
}

async function send<T>(tabId: number, msg: ContentMessage): Promise<T> {
  try {
    return await chrome.tabs.sendMessage(tabId, msg);
  } catch {
    // Tab opened before the extension was installed/updated: inject the content script, retry once.
    const files = chrome.runtime.getManifest().content_scripts?.[0]?.js ?? [];
    await chrome.scripting.executeScript({ target: { tabId }, files });
    return await chrome.tabs.sendMessage(tabId, msg);
  }
}

export async function detect(adapter: PortalAdapter): Promise<Detection | null> {
  const tab = await activePortalTab(adapter);
  if (!tab?.id) return null;
  try {
    const r = await send<{ step: string | null; missing: string[]; dialog: string | null }>(tab.id, { type: 'genie:detect' });
    return { tabId: tab.id, onPortal: true, ...r };
  } catch {
    return { tabId: tab.id, onPortal: true, step: null, missing: [], dialog: null };
  }
}

export const scan = (tabId: number) => send<unknown[]>(tabId, { type: 'genie:scan' });

export async function runFill(
  tabId: number, step: StepSpec, source: FillSource,
  onResult: (r: FieldResult) => void, shouldStop: () => boolean,
): Promise<'done' | 'stopped' | 'reloaded'> {
  let reloaded = false;
  const onUpdated = (id: number, info: { status?: string }) => { if (id === tabId && info.status === 'loading') reloaded = true; };
  chrome.tabs.onUpdated.addListener(onUpdated);
  try {
    for (const f of step.fields) {
      if (shouldStop()) return 'stopped';
      if (reloaded) return 'reloaded';
      const req: FillRequest = { id: f.id, label: f.label, kind: f.kind, value: f.value(source), maxLength: f.maxLength, allowed: f.allowed };
      let res: FieldResult;
      try {
        res = await chrome.tabs.sendMessage(tabId, { type: 'genie:fill', field: req } satisfies ContentMessage);
        if (!res) throw new Error('no reply');
      } catch {
        return 'reloaded'; // frame went away (refresh / navigation)
      }
      onResult(res);
      await new Promise((r) => setTimeout(r, 120)); // let jQuery / DWR handlers settle
    }
    return reloaded ? 'reloaded' : 'done';
  } finally {
    chrome.tabs.onUpdated.removeListener(onUpdated);
  }
}
