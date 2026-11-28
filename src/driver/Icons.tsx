// The portal's drawn marks.
//
// Before these, the controls a driver touches most were typed characters:
// ‹ and › walked the weeks, ✕ dismissed every band, and the tab bar was
// five words with nothing to find them by at a glance. A glyph is drawn by
// whichever font the phone falls back to — ‹ at 21px in Inter sits high
// and thin, ✕ arrives as an emoji on some Android builds — so the same
// control looked different on every driver's phone. These are one stroke,
// one weight, one grid, in currentColor, so they take the ink of whatever
// they sit in and follow the paper tokens with no colour of their own.
//
// 24-unit grid, 1.75 stroke: the shared Icon.tsx draws the passenger
// site at 1.4, which on white at tab-bar size reads as a hairline in
// sunlight. Always aria-hidden — every control that carries one also
// carries its words, as a label or an aria-label.

export type DIconName =
  | "chevron-left" | "chevron-right" | "chevron-down" | "close"
  | "schedule" | "pool" | "earnings" | "history" | "profile";

const PATHS: Record<DIconName, string> = {
  "chevron-left": '<path d="M15 18l-6-6 6-6"/>',
  "chevron-right": '<path d="M9 18l6-6-6-6"/>',
  "chevron-down": '<path d="M6 9l6 6 6-6"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  // a page of the diary: the roster
  schedule: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="M8 14h3"/>',
  // a tray of open work, waiting to be taken
  pool: '<path d="M3.5 13.5l2.6-7.2A2 2 0 0 1 8 5h8a2 2 0 0 1 1.9 1.3l2.6 7.2V18a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><path d="M3.5 13.5H8l1.5 2.5h5l1.5-2.5h4.5"/>',
  // a week of columns: the earnings chart's own shape
  earnings: '<path d="M4 20h16"/><path d="M7 16.5v-4M12 16.5V7M17 16.5v-7"/>',
  // the clock turned back
  history: '<path d="M3.8 12a8.2 8.2 0 1 0 2.4-5.8"/><path d="M3.5 4v4h4"/><path d="M12 8v4.2l2.8 1.8"/>',
  profile: '<circle cx="12" cy="8.5" r="3.7"/><path d="M4.8 20a7.2 7.2 0 0 1 14.4 0"/>',
};

export default function DIcon({ name, size = 20 }: { name: DIconName; size?: number }) {
  return (
    <svg
      className="drv-ic"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      dangerouslySetInnerHTML={{ __html: PATHS[name] }}
    />
  );
}
