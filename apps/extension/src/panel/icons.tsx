// Small outline icon set (24px grid, 1.8 stroke), lucide-style. No icon font: keeps the extension offline-safe.
import type { SVGAttributes } from 'preact';
import tileUrl from '../../../../brand/svg/genie-tile.svg';
import wordmarkUrl from '../../../../brand/svg/genie-wordmark.svg';

const paths: Record<string, string[]> = {
  check: ['M20 6 9 17l-5-5'],
  upload: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'M17 8l-5-5-5 5', 'M12 3v12'],
  swap: ['M8 3 4 7l4 4', 'M4 7h16', 'm16 21 4-4-4-4', 'M20 17H4'],
  logout: ['M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4', 'm16 17 5-5-5-5', 'M21 12H9'],
  sliders: ['M4 21v-7', 'M4 10V3', 'M12 21v-9', 'M12 8V3', 'M20 21v-5', 'M20 12V3', 'M1 14h6', 'M9 8h6', 'M17 16h6'],
  alert: ['M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z', 'M12 9v4', 'M12 17h.01'],
  passport: ['M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z', 'M12 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', 'M8 17h8'],
  mail: ['M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z', 'm22 6-10 7L2 6'],
  plane: ['M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z'],
  stop: ['M7 7h10v10H7z'],
  chevron: ['m6 9 6 6 6-6'],
  x: ['M18 6 6 18', 'm6 6 12 12'],
  copy: ['M9 9h11v11H9z', 'M5 15H4V4h11v1'],
  plus: ['M12 5v14', 'M5 12h14'],
  globe: ['M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z', 'M2 12h20', 'M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20z'],
  refresh: ['M21 12a9 9 0 1 1-2.6-6.4', 'M21 3v6h-6'],
  minus: ['M5 12h14'],
  lock: ['M5 11h14a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1z', 'M8 11V7a4 4 0 0 1 8 0v4'],
  building: ['M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16', 'M16 9h2a2 2 0 0 1 2 2v10', 'M2 21h20', 'M8 7h4', 'M8 11h4', 'M8 15h4'],
  scan: ['M3 7V5a2 2 0 0 1 2-2h2', 'M17 3h2a2 2 0 0 1 2 2v2', 'M21 17v2a2 2 0 0 1-2 2h-2', 'M7 21H5a2 2 0 0 1-2-2v-2', 'M7 12h10'],
};

export function Icon({ name, size = 16, ...rest }: { name: keyof typeof paths; size?: number } & SVGAttributes<SVGSVGElement>) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" {...rest}>
      {paths[name].map((d) => <path d={d} />)}
    </svg>
  );
}

// Brand geometry from brand/build.mjs (keep in sync: run `node brand/build.mjs` and copy the sparkle body here).
const SPARKLE = (
  <>
    <path d="M0 -31Q3.6 -3.6 22.5 0Q3.6 3.6 0 31Q-3.6 3.6 -22.5 0Q-3.6 -3.6 0 -31Z" />
    <circle cx="0" cy="-27.1" r="5.4" /><circle cx="18.6" cy="0" r="5.4" /><circle cx="0" cy="27.1" r="5.4" /><circle cx="-18.6" cy="0" r="5.4" /><circle cx="0" cy="0" r="5" />
  </>
);

/** The Genie app tile, straight from the generated brand assets. */
export const Spark = ({ size = 28 }: { size?: number }) => <img src={tileUrl} width={size} height={size} alt="" />;

/** The custom genie wordmark. */
export const Wordmark = ({ height = 24 }: { height?: number }) => <img src={wordmarkUrl} height={height} alt="genie" style={{ display: 'block' }} />;

/** The sparkle alone (inherits currentColor), for buttons and chips. */
export function SparkGlyph({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="-27 -33 54 66" aria-hidden="true">
      <g fill="currentColor">{SPARKLE}</g>
    </svg>
  );
}
