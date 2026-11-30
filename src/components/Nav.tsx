import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useStartBooking } from "../booking/useStartBooking";
import { useAuth } from "../booking/useAuth";
import { displayNameOf, initialsOf } from "../lib/displayName";
import { lockBody, unlockBody } from "../lib/bodyLock";

// §06 — the four the mockup names, and the step strip ahead of them. "My trips" leaves the rail: it is an
// account destination, and it now sits with the account itself on the right.
const LINKS = [
  // Each label names what it actually opens. "Services" landed on four
  // reasons to book and "About Us" on the FAQ — a company story the page
  // does not tell, which is a promise broken one click in.
  //
  // In page order, so the rail is also a table of contents. "How it works"
  // is the route (Journey.tsx), which carries the reasons to book as well;
  // "Why Cabby's" went when the pillars merged into it, rather than stay
  // as a second link to the same place. The FAQ link pointed at
  // /#about, the FAQ's old id, which promised an About section the page
  // does not have; it is /#faq now, and HashScroll still answers /#about.
  { label: "How it works", href: "/#how-it-works" },
  { label: "Vehicles", href: "/#fleet" },
  // FAQ left the rail for the driver page, by the owner's word; the FAQ
  // itself is still on the landing page and in the footer.
  { label: "Drive with us", href: "/drive-with-us" },
  // Contact lands on the footer's "Reach us" column, by the owner's choice;
  // "Contact support" there is the way into /support. It briefly opened
  // /support directly, which was not what was asked for.
  { label: "Contact", href: "/#contact" },
];

export default function Nav({ onSignIn }: { onSignIn: () => void }) {
  const startBooking = useStartBooking();
  // `account`, not `user`: booking as a guest mints an anonymous session, and
  // a receipt is not an identity — that must still read as signed out.
  const { account, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  // Off until measured: a page with no hero never turns it on, so the bar
  // is a surface from its first frame there and is never transparent
  // waiting on a script.
  const [onHero, setOnHero] = useState(false);
  // Tucked away while the page is being scrolled, so the pill is not over
  // what someone is reading (see .nav.tuck).
  const [tucked, setTucked] = useState(false);
  // Which section of the landing page is on screen, for the oval behind
  // its link (see .nl-oval). Null above the first one and on pages without
  // these sections.
  const [here, setHere] = useState<string | null>(null);
  // A rail link that is a page of its own (Drive with us) is "here" when
  // its page is open: the oval sits on it there, as it sits on a section.
  const { pathname } = useLocation();
  const onPage = LINKS.find((l) => !l.href.includes("#") && l.href === pathname)?.href ?? null;
  const active = onPage ?? here;
  const navRef = useRef<HTMLElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const linksRef = useRef<HTMLDivElement>(null);
  const ovalRef = useRef<HTMLSpanElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const avatarRef = useRef<HTMLButtonElement>(null);
  const locked = useRef(false);

  function close() {
    setOpen(false);
    triggerRef.current?.focus();
  }

  function closeMenu() {
    setMenu(false);
    avatarRef.current?.focus();
  }

  // Over the hero the rail is no bar at all — wordmark, links and the CTA
  // sit straight on the photograph, the way the reference sets its nav.
  // Past it, the rail is over moving text and needs a ground and a line
  // under it (see .nav.on-hero). The switch is the hero's bottom edge
  // passing under the bar's bottom edge, read by an IntersectionObserver
  // whose root is the viewport less the bar. It replaces a scroll listener
  // that compared scrollY with offsetTop + offsetHeight - 80: a forced
  // layout read on every frame of scroll, and an 80 standing in for a bar
  // that is 70px on a desktop and 60px on a phone, so the switch landed
  // 10-20px away from the edge it was meant to mark.
  //
  // A layout effect, so the first paint on the landing page is already the
  // clear bar: measured after paint, it would draw a solid bar and then
  // fade it out on arrival. The account pages mount this nav with no hero
  // (#top) and keep the surface.
  useLayoutEffect(() => {
    const hero = document.getElementById("top");
    const bar = navRef.current;
    if (!hero || !bar) return;
    // Without an observer nothing would ever turn the ground back on, and
    // a clear bar over the FAQ is unreadable — so no observer, no clear bar.
    if (typeof IntersectionObserver === "undefined") return;
    const clear = bar.offsetHeight;
    setOnHero(hero.getBoundingClientRect().bottom > clear);
    const io = new IntersectionObserver(
      ([entry]) => setOnHero(entry.isIntersecting),
      { rootMargin: `-${clear}px 0px 0px 0px` },
    );
    io.observe(hero);
    return () => io.disconnect();
  }, []);

  // The owner's rule for the pill: there from the start; out of the way
  // while someone scrolls DOWN, reading, so it never sits over the text;
  // back the moment they scroll up (heading back is looking for it), when
  // they pause, or near the top. "Paused" is no scroll event for REST_MS.
  // It first tucked on any scroll, up included, and the owner asked for up
  // to bring it back. A few pixels either way is a trackpad settling, not
  // a direction, so moves under SLOP are ignored. scrollY is a cached value,
  // not a layout read: a comparison per frame and a render only on a flip.
  useEffect(() => {
    const TOP = 80;
    const REST_MS = 650;
    const SLOP = 6;
    let frame = 0;
    let rest = 0;
    let lastY = window.scrollY;
    const read = () => {
      frame = 0;
      const y = window.scrollY;
      const dy = y - lastY;
      if (Math.abs(dy) < SLOP && y > TOP) return;
      lastY = y;
      window.clearTimeout(rest);
      if (y <= TOP || dy < 0) { setTucked(false); return; }
      setTucked(true);
      rest = window.setTimeout(() => setTucked(false), REST_MS);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(read); };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
      window.clearTimeout(rest);
    };
  }, []);

  // The pill's width is its contents', and max-width cannot animate to
  // max-content — so the contents are measured and the width handed to CSS
  // as a number it can ease towards. The grid keeps its 1fr auto 1fr, so
  // the links stay centred and nothing jumps sideways as it draws in: the
  // two outer tracks are each as wide as the wider of wordmark and right
  // cluster. Re-measured when any of them changes size (Sign in becoming
  // an avatar, fonts arriving).
  useLayoutEffect(() => {
    const inner = innerRef.current;
    if (!inner || typeof ResizeObserver === "undefined") return;
    const parts = Array.from(inner.children).filter((el) => !(el as HTMLElement).hidden) as HTMLElement[];
    const measure = () => {
      const [brand, links, right] = parts;
      if (!brand || !links || !right) return;
      // Under 1100 the links are in the sheet and the grid is "1fr auto":
      // wordmark and cluster side by side, no centre track to balance.
      // fractional widths, rounded up: offsetWidth rounds down, and a pill
      // a fraction too narrow wraps its last word
      const w = (el: HTMLElement) => Math.ceil(el.getBoundingClientRect().width);
      const middle = links.offsetParent ? w(links) : 0;
      const content = middle
        ? Math.max(w(brand), w(right)) * 2 + middle
        : w(brand) + w(right);
      inner.style.setProperty("--pill-content", `${content}px`);
      inner.style.setProperty("--pill-gaps", middle ? "2" : "1");
    };
    measure();
    const ro = new ResizeObserver(measure);
    parts.forEach((p) => ro.observe(p));
    return () => ro.disconnect();
  }, [account]);

  // The section on screen is the last one whose top has passed a line 40%
  // down the viewport. Read on scroll, once a frame: four rectangles, and
  // only on the landing page, where the sections exist. (An observer on the
  // line was tried and missed jumps — Home, or a link, carries a section
  // straight past the line without it ever touching it, and the mark stayed
  // on FAQ at the top of the page.) The footer (Contact) is too short to
  // reach the line on a tall screen, so the foot of the page counts as
  // Contact. Above the first section nothing is marked: the hero is not a
  // link on the bar.
  useEffect(() => {
    // In page order. FAQ has no link on the rail any more, but it is still
    // tracked: without it, reading the FAQ left "Vehicles" lit for a section
    // it is not. On the FAQ nothing is marked.
    const ids = ["how-it-works", "fleet", "faq", "contact"];
    const els = ids.map((id) => document.getElementById(id));
    if (!els.some(Boolean)) return;
    let frame = 0;
    const read = () => {
      frame = 0;
      const line = window.innerHeight * 0.4;
      // scrollY > 0: at the very top nothing is marked, even on a page short
      // enough to reach its foot without moving
      const atFoot = window.scrollY > 0
        && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      let found: string | null = null;
      els.forEach((el, i) => { if (el && el.getBoundingClientRect().top <= line) found = ids[i]; });
      setHere(atFoot && els[els.length - 1] ? ids[ids.length - 1] : found);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(read); };
    read();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  // The oval is one element that slides to the active link, rather than a
  // background on the link itself, so moving between sections reads as one
  // mark travelling along the bar instead of one blinking out and another
  // in. Placed from the link's own box; re-placed when the bar resizes.
  useLayoutEffect(() => {
    const links = linksRef.current;
    const oval = ovalRef.current;
    if (!links || !oval) return;
    const place = () => {
      const a = active ? links.querySelector<HTMLElement>(`a[data-sec="${active}"]`) : null;
      if (!a) { oval.classList.remove("on"); return; }
      // From nowhere it appears where it belongs; from another link it
      // slides. Sliding in from the bar's left edge on page load read as
      // something going wrong.
      const fresh = !oval.classList.contains("on");
      oval.classList.toggle("still", fresh);
      oval.style.setProperty("--x", `${a.offsetLeft}px`);
      oval.style.setProperty("--w", `${a.offsetWidth}px`);
      oval.classList.add("on");
      if (fresh) requestAnimationFrame(() => requestAnimationFrame(() => oval.classList.remove("still")));
    };
    place();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(place);
    ro.observe(links);
    return () => ro.disconnect();
  }, [active]);

  // body lock + focus management while the sheet is open
  useEffect(() => {
    if (open && !locked.current) {
      locked.current = true;
      lockBody();
      panelRef.current?.querySelector<HTMLElement>("a,button")?.focus();
    } else if (!open && locked.current) {
      locked.current = false;
      unlockBody();
    }
  }, [open]);
  useEffect(() => () => { if (locked.current) unlockBody(); }, []);

  // Escape closes; Tab stays inside the sheet
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") { e.preventDefault(); close(); return; }
      if (e.key !== "Tab" || !panelRef.current) return;
      const items = panelRef.current.querySelectorAll<HTMLElement>("a[href],button:not([disabled])");
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  // The account menu is a dropdown, not a dialog: Escape and a click anywhere
  // else put it away, and it never traps focus or locks the page behind it.
  useEffect(() => {
    if (!menu) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") { e.preventDefault(); closeMenu(); }
    }
    function onDown(e: PointerEvent) {
      const t = e.target as Node;
      if (menuRef.current?.contains(t) || avatarRef.current?.contains(t)) return;
      setMenu(false);
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [menu]);

  // The session can end from another tab; a menu about an account that is
  // gone should not stay on screen.
  useEffect(() => { if (!account) setMenu(false); }, [account]);

  const email = account?.email;
  const name = displayNameOf(account);

  async function handleSignOut() {
    setMenu(false);
    setOpen(false);
    await signOut();
  }

  // never tucked with the account menu or the sheet open: the scroll that
  // follows opening one would carry it away from under the hand
  const tuck = tucked && !menu && !open;

  return (
    <nav ref={navRef} className={`nav pill${onHero ? " on-hero" : ""}${tuck ? " tuck" : ""}`}>
      {/* The bar is full bleed so the hairline reaches both edges; its
          contents take the hero's own container, or the wordmark lands
          160px left of the headline on a wide screen. Three columns, the
          outer two equal, so the links sit on the page's centre line and
          not on whatever is left between the wordmark and the CTA. */}
      <div className="nav-inner" ref={innerRef}>
      {/* A plain link, not a router <Link>: the owner wants the wordmark to
          reload the home page. As a <Link> it did nothing on the landing
          page itself — already at "/", the router swallowed the click — and
          from /#faq it changed the URL without leaving the section. A real
          navigation lands at the top of a fresh page from anywhere. */}
      <a href="/" className="brand" aria-label="Cabby's — Home">Cabby<span className="ap">'</span>s</a>

      <div className="nlinks" ref={linksRef}>
        <span className="nl-oval" ref={ovalRef} aria-hidden="true" />
        {LINKS.map((l) => {
          const sec = l.href.split("#")[1];
          return (
            <Link key={l.href} to={l.href} data-sec={sec ?? l.href}
              aria-current={sec ? (active === sec ? "location" : undefined) : (active === l.href ? "page" : undefined)}>
              {l.label}
            </Link>
          );
        })}
      </div>

      <div className="nright">
        {account ? (
          /* The address is an account detail, not a name — it belongs in
             the menu, not across the middle of the bar. */
          <div className="nacct-wrap">
            <button
              ref={avatarRef}
              type="button"
              className={`navatar${menu ? " on" : ""}`}
              onClick={() => setMenu((m) => !m)}
              aria-expanded={menu}
              aria-controls="nav-account"
              aria-label={`Account — ${name}`}
            >
              <span aria-hidden="true">{initialsOf(account)}</span>
            </button>

            {menu && (
              <div className="nmenu" id="nav-account" ref={menuRef}>
                <div className="nm-who">
                  <span className="nm-name">{name}</span>
                  {email && <span className="nm-mail">{email}</span>}
                </div>
                <Link to="/trips" onClick={() => setMenu(false)}>My trips</Link>
                <Link to="/profile" onClick={() => setMenu(false)}>Profile</Link>
                <button type="button" className="nm-out" onClick={handleSignOut}>
                  Sign out
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            <button type="button" className="nsign" onClick={onSignIn}>Sign in</button>
            {/* On a phone there is no room for the words, so the account is a
                mark beside the menu, as the avatar is once signed in — the
                owner asked for the profile next to the menu. */}
            <button type="button" className="nsign-ic" onClick={onSignIn} aria-label="Sign in">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="8.5" r="3.6" /><path d="M4.8 20a7.2 7.2 0 0 1 14.4 0" />
              </svg>
            </button>
          </>
        )}
        {/* "Book" on a phone, "Book now" with the room for it: the verb is
            the whole instruction, and the short form keeps the bar to one
            line at 320px. The accessible name is always the full one. */}
        <button type="button" className="nbtn" onClick={() => startBooking()} aria-label="Book now">
          <span className="nb-full" aria-hidden="true">Book now</span>
          <span className="nb-short" aria-hidden="true">Book</span>
        </button>
        {/* below 1100px the links collapse in here — without this,
            My trips and Sign in are unreachable on a phone */}
        <button
          ref={triggerRef}
          type="button"
          className={`nburger${open ? " on" : ""}`}
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
          aria-controls="nav-sheet"
          onClick={() => setOpen((o) => !o)}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            {open ? <path d="M5 5l14 14M19 5L5 19" /> : <path d="M3 6h18M3 12h18M3 18h18" />}
          </svg>
        </button>
      </div>
      </div>

      {open && (
        <>
          <div className="nav-scrim" onClick={close} aria-hidden="true" />
          <div
            className="nav-sheet"
            id="nav-sheet"
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-label="Menu"
          >
            {account && (
              <div className="sheet-who">
                <span className="sheet-av" aria-hidden="true">{initialsOf(account)}</span>
                <span className="sheet-id">
                  <span className="nm-name">{name}</span>
                  {email && <span className="nm-mail">{email}</span>}
                </span>
              </div>
            )}
            {LINKS.map((l) => (
              <Link key={l.href} to={l.href} onClick={() => setOpen(false)}>
                {l.label}
              </Link>
            ))}
            {/* My trips left the rail for the account cluster (§06). On a
                phone that cluster is this sheet, so it lands here — dropping
                it from LINKS must not put it out of reach. */}
            {account && (
              <>
                <Link to="/trips" onClick={() => setOpen(false)}>My trips</Link>
                <Link to="/profile" onClick={() => setOpen(false)}>Profile</Link>
              </>
            )}
            {account ? (
              <button type="button" className="sheet-out" onClick={handleSignOut}>Sign out</button>
            ) : (
              <button type="button" onClick={() => { setOpen(false); onSignIn(); }}>Sign in</button>
            )}
            <button
              type="button"
              className="sheet-cta"
              onClick={() => { setOpen(false); startBooking(); }}
            >
              Book now
            </button>
          </div>
        </>
      )}
    </nav>
  );
}
