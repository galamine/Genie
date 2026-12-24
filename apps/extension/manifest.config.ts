import { defineManifest } from '@crxjs/vite-plugin';
import pkg from './package.json' with { type: 'json' };

export default defineManifest<string>({
  manifest_version: 3,
  name: 'Genie by Galamane',
  short_name: 'Genie',
  description: 'Reads a passport once and fills visa portal forms (Oman eVisa).',
  version: pkg.version,
  icons: { 16: 'icons/icon-16.png', 32: 'icons/icon-32.png', 48: 'icons/icon-48.png', 128: 'icons/icon-128.png' },
  action: { default_title: 'Open Genie', default_icon: { 16: 'icons/icon-16.png', 32: 'icons/icon-32.png', 48: 'icons/icon-48.png', 128: 'icons/icon-128.png' } },
  side_panel: { default_path: 'src/panel/index.html' },
  background: { service_worker: 'src/background.ts', type: 'module' },
  permissions: ['sidePanel', 'storage', 'scripting', 'tabs'],
  host_permissions: ['https://evisa.rop.gov.om/*', 'file:///*'],
  content_scripts: [
    {
      // file:/// is for testing against saved portal pages ("Allow access to file URLs" must be on).
      matches: ['https://evisa.rop.gov.om/*', 'file:///*'],
      js: ['src/content/portal.ts'],
      run_at: 'document_idle',
    },
  ],
});
