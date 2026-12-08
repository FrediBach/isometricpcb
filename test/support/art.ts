/** SVG artwork for the board art tests. */

/** A logo in the manner drawing programs export: a style sheet, a group transform, a knockout, a stroke and an arc. */
export const LOGO = `<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100">
  <defs><style>.plate{fill:#1a1a1a}.cut{fill:#fff}</style><circle id="dot" r="6"/></defs>
  <title>Logo</title>
  <g transform="translate(10 10)">
    <rect class="plate" width="80" height="80" rx="8"/>
    <circle class="cut" cx="40" cy="40" r="20"/>
  </g>
  <path d="M110 20 h40 a20 20 0 0 1 0 40 h-40z" fill="none" stroke="black" stroke-width="6"/>
  <use href="#dot" x="180" y="80"/>
  <text x="0" y="0">ignored</text>
</svg>`;
