/** Hand-drawn style inline SVG icons (no icon font, no emoji). */
const s = (body: string, vb = '0 0 24 24') =>
  `<svg viewBox="${vb}" fill="none" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  settings: s('<path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>'),
  help: s('<circle cx="12" cy="12" r="9.5"/><path d="M9.3 9.2a2.8 2.8 0 0 1 5.4 1c0 1.9-2.7 2.4-2.7 4"/><circle cx="12" cy="17.6" r="0.6" fill="currentColor"/>'),
  restart: s('<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3.5 4v4.5H8"/>'),
  rotate: s('<path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20 4.5V9h-4.5"/>'),
  book: s('<path d="M4 5.5c2.5-1.3 5.2-1.3 8 0v14c-2.8-1.3-5.5-1.3-8 0Z"/><path d="M20 5.5c-2.5-1.3-5.2-1.3-8 0v14c2.8-1.3 5.5-1.3 8 0Z"/>'),
  lock: s('<rect x="5" y="11" width="14" height="9.5" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
  check: s('<path d="M5 12.5 10 17.5 19 7"/>'),
  close: s('<path d="M6 6l12 12M18 6 6 18"/>'),
  share: s('<path d="M12 3v12"/><path d="M7.5 7.5 12 3l4.5 4.5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/>'),
  play: s('<path d="M7 5v14l11-7Z" fill="currentColor" stroke="none"/>'),
  calendar: s('<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'),
  leaf: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5c1.6 2.2 4.2 2.6 6 2.2-.3 2 .5 3.6 2.5 4.6-1.6 1.2-2 2.8-1.4 4.6-2 .1-3.4 1.1-3.9 3.2-1.4-1.3-2.4-1.5-3.2-1.5s-1.8.2-3.2 1.5c-.5-2.1-1.9-3.1-3.9-3.2.6-1.8.2-3.4-1.4-4.6 2-1 2.8-2.6 2.5-4.6 1.8.4 4.4 0 6-2.2Z" fill="#d27b3b" stroke="#8a4524" stroke-width="1.2" stroke-linejoin="round"/><path d="M12 9v12.5" stroke="#8a4524" stroke-width="1.4" stroke-linecap="round"/></svg>`,
  spark: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5 14 9l6.5 2-6.5 2-2 6.5-2-6.5L3.5 11 10 9Z" fill="#e0a83e" stroke="#9a6a1e" stroke-width="1.2" stroke-linejoin="round"/></svg>`,
};

/** Acorn logo. */
export const LOGO = `<svg class="brand-logo" viewBox="0 0 64 64" aria-hidden="true">
  <ellipse cx="32" cy="58" rx="16" ry="3.5" fill="rgba(74,48,34,0.18)"/>
  <path d="M32 54c-9 0-15-8-15-18 0-3 1-5 1-5h28s1 2 1 5c0 10-6 18-15 18Z" fill="#e0a548" stroke="#8a5a2c" stroke-width="2.4"/>
  <path d="M24 38c1 6 4 10 7 12" stroke="#f4cf86" stroke-width="3" stroke-linecap="round" fill="none"/>
  <path d="M13.5 31c0-8 8-13 18.5-13s18.5 5 18.5 13c0 2-1.5 3-3 3H16.5c-1.5 0-3-1-3-3Z" fill="#8a5631" stroke="#5c381e" stroke-width="2.4"/>
  <path d="M20 26h24M18 30h28" stroke="#6d4325" stroke-width="1.6" stroke-linecap="round" opacity="0.7"/>
  <path d="M32 18c0-5 2-8 6-10" stroke="#5c381e" stroke-width="3" stroke-linecap="round" fill="none"/>
  <path d="M39 9c4-3 9-2 11 1-4 2-8 2-11-1Z" fill="#9aaa78" stroke="#5c6b44" stroke-width="1.8"/>
</svg>`;

/** Food silhouettes for the help legend (match the in-game models). */
export const FOOD_SVG = [
  // acorn
  `<svg viewBox="0 0 40 40"><path d="M20 36c-6 0-10-6-10-12h20c0 6-4 12-10 12Z" fill="#e0a548" stroke="#8a5a2c" stroke-width="1.8"/><path d="M8.5 21c0-5 5-8.5 11.5-8.5S31.5 16 31.5 21c0 1.3-1 2-2 2h-19c-1 0-2-.7-2-2Z" fill="#9a6236" stroke="#5c381e" stroke-width="1.8"/><path d="M20 12.5c0-3 1-5 3.5-6.5" stroke="#5c381e" stroke-width="2" stroke-linecap="round" fill="none"/></svg>`,
  // chestnut
  `<svg viewBox="0 0 40 40"><path d="M20 5c2 3 11 9 11 18 0 6-4.5 11-11 11S9 29 9 23c0-9 9-15 11-18Z" fill="#6e3520" stroke="#3e1d10" stroke-width="1.8"/><path d="M9.6 26.5c3 2.6 6.6 3.5 10.4 3.5s7.4-.9 10.4-3.5C29.5 31 25.5 34 20 34s-9.5-3-10.4-7.5Z" fill="#d8bf93" stroke="#3e1d10" stroke-width="1.6"/><path d="M15 14c-1.5 2-2.5 4.5-2.5 7" stroke="#b0653a" stroke-width="2" stroke-linecap="round" fill="none"/></svg>`,
  // mushroom
  `<svg viewBox="0 0 40 40"><path d="M16 22h8l1.5 12c0 1.2-2.5 2-5.5 2s-5.5-.8-5.5-2Z" fill="#efe0c2" stroke="#7a5a44" stroke-width="1.8"/><path d="M4.5 22C5 13 11.5 6 20 6s15 7 15.5 16c0 .8-.7 1.5-1.5 1.5H6c-.8 0-1.5-.7-1.5-1.5Z" fill="#c4553a" stroke="#7d2e1d" stroke-width="1.8"/><circle cx="14" cy="14" r="2.2" fill="#f6ead2"/><circle cx="23" cy="11" r="1.8" fill="#f6ead2"/><circle cx="27.5" cy="17.5" r="2" fill="#f6ead2"/><circle cx="19" cy="18.5" r="1.4" fill="#f6ead2"/></svg>`,
  // pinecone
  `<svg viewBox="0 0 40 40"><path d="M20 3.5c5.5 2.5 10 9.5 10 17.5 0 8-4.5 14.5-10 15.5-5.5-1-10-7.5-10-15.5 0-8 4.5-15 10-17.5Z" fill="#7f7a4a" stroke="#45401f" stroke-width="1.8"/><g fill="#a39a62" stroke="#45401f" stroke-width="1.2" stroke-linejoin="round"><path d="M14 13l3 3.5 3-3.5 3 3.5 3-3.5"/><path d="M11.5 19.5l3.3 4 3.4-4 3.6 4 3.4-4 3.3 4"/><path d="M12 26.5l3.3 3.8 3-3.8 3.4 3.8 3-3.8 3.3 3.8"/></g><path d="M17.5 4.5l2.5 4 2.5-4" stroke="#45401f" stroke-width="1.4" fill="none" stroke-linecap="round"/></svg>`,
  // berries
  `<svg viewBox="0 0 40 40"><path d="M20 9c0-3 2-5 5-5" stroke="#5c6b44" stroke-width="2" stroke-linecap="round" fill="none"/><path d="M21 7c3-3 8-3 10 0-3 2-7 2-10 0Z" fill="#9aaa78" stroke="#5c6b44" stroke-width="1.4"/><g fill="#5b3f78" stroke="#2f1f42" stroke-width="1.5"><circle cx="14.5" cy="15" r="4.6"/><circle cx="24.5" cy="14.5" r="4.6"/><circle cx="19.5" cy="21.5" r="4.6"/><circle cx="11.5" cy="23.5" r="4.4"/><circle cx="27.5" cy="23" r="4.4"/><circle cx="19.5" cy="30" r="4.4"/></g><g fill="#a68cc4"><circle cx="13" cy="13.5" r="1.1"/><circle cx="23" cy="13" r="1.1"/><circle cx="18" cy="20" r="1.1"/></g></svg>`,
];

/** Small rule illustrations (5x4 grids) for the help screen. */
export function gridIllustration(rows: string[], colors: Record<string, string>): string {
  const cs = 12, pad = 2;
  const w = rows[0].length * cs + pad * 2, h = rows.length * cs + pad * 2;
  let body = `<rect x="0" y="0" width="${w}" height="${h}" rx="5" fill="#a9714a"/>`;
  rows.forEach((r, y) => [...r].forEach((ch, x) => {
    body += `<rect x="${pad + x * cs + 1}" y="${pad + y * cs + 1}" width="${cs - 2}" height="${cs - 2}" rx="2.5" fill="#d8ac7a"/>`;
    if (ch !== '.') {
      const c = colors[ch] ?? '#999';
      if (ch === 'L') body += `<path d="M${pad + x * cs + 6} ${pad + y * cs + 2}l3 3-1 4h-4l-1-4Z" fill="${c}"/>`;
      else body += `<circle cx="${pad + x * cs + 6}" cy="${pad + y * cs + 6}" r="3.8" fill="${c}" stroke="rgba(0,0,0,.25)" stroke-width="0.8"/>`;
    }
    if (ch === 'o') body += `<rect x="${pad + x * cs + 0.5}" y="${pad + y * cs + 0.5}" width="${cs - 1}" height="${cs - 1}" rx="3" fill="none" stroke="#fff4cf" stroke-width="1.4"/>`;
  }));
  return `<svg class="ill" viewBox="0 0 ${w} ${h}" aria-hidden="true">${body}</svg>`;
}
