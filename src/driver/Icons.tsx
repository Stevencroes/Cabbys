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
  | "schedule" | "pool" | "earnings" | "history" | "profile"
  | "today" | "navigate" | "phone" | "chat" | "bell" | "search" | "arrow-right" | "alert" | "check";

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
  // the shift: a clock face with the hand at "now", inside the day's sun
  today: '<circle cx="12" cy="12" r="8.2"/><path d="M12 7.5V12l3 2"/>',
  // a heading arrow, the shape every maps app draws for "go"
  navigate: '<path d="M4.5 11.2 19.5 4.5l-6.7 15-1.9-6.4z"/>',
  phone: '<path d="M6.5 3.5h3l1.5 4-2 1.5a12 12 0 0 0 6 6l1.5-2 4 1.5v3a2 2 0 0 1-2.2 2A17 17 0 0 1 4.5 5.7 2 2 0 0 1 6.5 3.5Z"/>',
  chat: '<path d="M20 12a8 8 0 0 1-11.8 7L4 20l1.1-4A8 8 0 1 1 20 12Z"/>',
  bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>',
  "arrow-right": '<path d="M5 12h14M13 6l6 6-6 6"/>',
  alert: '<path d="M12 4 21 19.5H3z"/><path d="M12 10v4.2M12 17h.01"/>',
  check: '<path d="m5 12.5 4.2 4.2L19 7"/>',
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
