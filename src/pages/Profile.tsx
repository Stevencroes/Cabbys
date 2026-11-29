// ── /profile — the guest's account page ─────────────────────────────────
//
// The second version, after the owner found the first "too empty": one
// panel holding a name, a number and a password read as a form, not an
// account. This one is laid out the way an account settings page is —
// and still in /support's voice, which the owner approved: one serif
// heading, Inter for everything else, hairline rows, sentence-case pills.
//
//   Personal  — the name and number the booking form fills in
//   Billing   — what goes on receipts (src/lib/billing.ts)
//   Payments  — how you pay, and the latest payments with their receipts
//   Security  — the email (read only), the password, every device
//   Account   — the ways on, and how to ask for the account to be deleted
//
// One section at a time. The index (a pinned column on a desk, a row of
// pills under the heading on a phone) picks which one shows; the others
// are not in the page. All five stacked read as a long settings dump the
// owner did not want "just laying there". The choice lives in ?section=,
// so a link can open Billing directly and a reload stays where it was.
//
// Every value is a read-only row with its own Edit, opening its fields in
// place — so the page reads as a settled account rather than a wall of
// boxes waiting to be filled, and a guest changing their phone number is
// not shown a dozen fields to do it. One row opens at a time; the others'
// Edit steps back until it is saved or cancelled, so a half-typed change
// is never thrown away by opening the next one.
//
// What this page deliberately does NOT show, each because nothing behind
// it would honour it:
//   · an Add card button or a list of cards — there is no Stripe Customer
//     and nothing saves a card; each booking takes its own;
//   · an editable email — useAuth cannot change it;
//   · a Delete account button — nothing can delete one; the row asks
//     support instead, and says so.
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import Nav from "../components/Nav";
import Footer from "../components/Footer";
import Icon from "../components/Icon";
import FieldError from "../components/booking/FieldError";
import PaymentHistory from "../components/profile/PaymentHistory";
import { useAuthModal } from "../components/auth/AuthModal";
import { PASSWORD_MIN, authMessage, useAuth } from "../booking/useAuth";
import { fullNameOf, phoneOf } from "../lib/displayName";
import { isValidPhone, normalizePhone } from "../lib/contact";
import {
  billingOf, billedTo, tidy, checkName, checkCompany, checkTaxId, checkEmail, checkAddress, cleanAddress,
  addressLines, countryOptions, countryName, COMMON_COUNTRIES, BILLING_MAX,
  type Billing, type BillingAddress, type AddressErrors,
} from "../lib/billing";
import { supportHref } from "../lib/supportRequest";

/** Card payment exists only where the publishable key is set — the same
    switch the booking flow's payment step reads. */
const CARD_ENABLED = Boolean(import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY);

const SECTIONS = [
  { id: "personal", label: "Personal" },
  { id: "billing", label: "Billing" },
  { id: "payments", label: "Payments" },
  { id: "security", label: "Security" },
  { id: "account", label: "Account" },
] as const;
type SectionId = (typeof SECTIONS)[number]["id"];

type RowKey = "name" | "phone" | "bname" | "company" | "tax" | "address" | "bemail" | "password" | "everywhere";
type AuthError = { message?: string; code?: string; status?: number };
type Fields = { full_name?: string; phone?: string; billing?: Billing };
/** A save: null when it landed, the reason in words when it did not. */
type Save = (fields: Fields) => Promise<string | null>;

/**
 * authMessage() reads anything containing "password should be" as the
 * too-short error — and Supabase's refusal of an unchanged password reads
 * "New password should be different from the old password", so a guest
 * re-typing their current one was told to use more characters. Caught
 * here first, by its code.
 */
function passwordMessage(err: AuthError): string {
  if (err.code === "same_password" || /different from the old/i.test(err.message ?? ""))
    return "That's your current password. Choose a new one.";
  return authMessage(err);
}

// ── building blocks ─────────────────────────────────────────────────────

function Section({ id, title, desc, children }: { id: SectionId; title: string; desc: string; children: ReactNode }) {
  return (
    <section id={`pf-${id}`} className="pf-sec" aria-labelledby={`pf-${id}-h`} data-section={id}>
      <header className="pf-sec-head">
        {/* tabIndex -1: the index moves focus here, so a keyboard or screen
            reader continues from the section it jumped to */}
        <h2 id={`pf-${id}-h`} className="pf-sec-h" tabIndex={-1}>{title}</h2>
        <p className="pf-sec-d">{desc}</p>
      </header>
      {children}
    </section>
  );
}

/**
 * One fact, read only, with the control that changes it. Open, the same
 * row holds the fields — in place, where the eye already is — and the
 * label stays as the row's name, so the fields under it need none of
 * their own when there is only one.
 */
function Row({
  k, label, labelId, open = false, locked = false, onEdit, editRef, action = "Edit", named = true, saved, savedWord = "Saved",
  children, form,
}: {
  k: string; label: string; labelId: string; open?: boolean; locked?: boolean; onEdit?: () => void;
  editRef?: (el: HTMLButtonElement | null) => void; action?: string;
  /** whether the action's words need the row's name after them to say what they act on */
  named?: boolean; saved?: boolean; savedWord?: string;
  children?: ReactNode; form?: ReactNode;
}) {
  return (
    <div className={`pf-row${open ? " is-open" : ""}`} data-row={k}>
      <dt id={labelId} className="pf-row-k">{label}</dt>
      <dd className="pf-row-v">
        {open ? form : (
          <>
            <div className="pf-row-val">
              {children}
              {saved && (
                <span className="pf-saved" aria-hidden="true"><Icon name="check" size={16} /> {savedWord}</span>
              )}
            </div>
            {onEdit && (
              <button ref={editRef} type="button" className="sp-link pf-edit" onClick={onEdit} disabled={locked}>
                {action}{named && <span className="sr-only"> {label.toLowerCase()}</span>}
              </button>
            )}
          </>
        )}
      </dd>
    </div>
  );
}

/** A value, or the honest word for its absence — never a blank. */
function Val({ v, none = "Not added", hint }: { v: string; none?: string; hint?: ReactNode }) {
  return (
    <>
      {v ? <span className="pf-v">{v}</span> : <span className="pf-v is-none">{none}</span>}
      {hint && <span className="pf-v-hint">{hint}</span>}
    </>
  );
}

function Actions({ saving, dirty = true, submit = "Save", onCancel }: {
  saving: boolean; dirty?: boolean; submit?: string; onCancel: () => void;
}) {
  return (
    <div className="pf-acts">
      {/* Inert until something changed — saving what is already saved
          would only produce a "Saved" that means nothing. */}
      <button className="btn primary pf-btn" type="submit" disabled={saving || !dirty} aria-busy={saving || undefined}>
        {saving ? "Saving…" : submit}
      </button>
      <button type="button" className="sp-link" onClick={onCancel} disabled={saving}>Cancel</button>
    </div>
  );
}

/** Shared by every row form: the in-flight flag and the failure line. */
function useSaving() {
  const [saving, setSaving] = useState(false);
  const [fail, setFail] = useState<string | null>(null);
  async function run(what: string, save: () => Promise<string | null>) {
    if (saving) return;
    setFail(null);
    setSaving(true);
    const reason = await save();
    setSaving(false);
    // "Saved" only when the server said so. A guest told their number is
    // on file when it is not finds out at arrivals.
    if (reason) setFail(`${what} ${reason}`);
  }
  return { saving, fail, setFail, run };
}

type FormProps = { labelId: string; onDone: () => void; onCancel: () => void; onDirty: (d: boolean) => void; save: Save };

/**
 * A form of one text field, labelled by its row. Covers the name, the
 * number and four of the billing rows; what differs is passed in.
 */
function OneField({
  labelId, onDone, onCancel, onDirty, initial, check, commit, what, hint, input,
}: Omit<FormProps, "save"> & {
  initial: string;
  check: (v: string) => string | undefined;
  /** stores the value; resolves to the failure's reason, or null */
  commit: (v: string) => Promise<string | null>;
  what: string;
  hint?: string;
  input: React.InputHTMLAttributes<HTMLInputElement>;
}) {
  const uid = useId();
  const [v, setV] = useState(initial);
  const [err, setErr] = useState<string | undefined>();
  const ref = useRef<HTMLInputElement>(null);
  const { saving, fail, setFail, run } = useSaving();
  const dirty = tidy(v) !== tidy(initial);
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!dirty) return;
    const found = check(v);
    setErr(found);
    if (found) { ref.current?.focus(); return; }
    void run(what, async () => {
      const reason = await commit(v);
      if (!reason) onDone();
      return reason;
    });
  }

  return (
    <form className="sp-form pf-form" onSubmit={submit} noValidate>
      <div className="fld">
        <input
          ref={ref}
          autoFocus
          aria-labelledby={labelId}
          value={v}
          onChange={(e) => { setV(e.target.value); setErr(undefined); setFail(null); }}
          aria-invalid={!!err || undefined}
          aria-describedby={[hint && `${uid}-hint`, err && `${uid}-err`].filter(Boolean).join(" ") || undefined}
          {...input}
        />
        {hint && <p className="sp-hint" id={`${uid}-hint`}>{hint}</p>}
        <FieldError id={`${uid}-err`} message={err} />
      </div>
      {fail && <p className="ferr pf-fail" role="alert">{fail}</p>}
      <Actions saving={saving} dirty={dirty} onCancel={onCancel} />
    </form>
  );
}

const NO_ADDRESS: BillingAddress = { line1: "", city: "", postal_code: "", country: "" };

function AddressForm({ labelId, onDone, onCancel, onDirty, initial, commit }: Omit<FormProps, "save"> & {
  initial: BillingAddress | null;
  commit: (a: BillingAddress | null) => Promise<string | null>;
}) {
  const uid = useId();
  const start = initial ?? NO_ADDRESS;
  const [a, setA] = useState<BillingAddress>(start);
  const [errs, setErrs] = useState<AddressErrors>({});
  const refs = {
    country: useRef<HTMLSelectElement>(null),
    line1: useRef<HTMLInputElement>(null),
    city: useRef<HTMLInputElement>(null),
    postal_code: useRef<HTMLInputElement>(null),
  };
  const { saving, fail, setFail, run } = useSaving();
  const options = useMemo(countryOptions, []);
  const dirty = (Object.keys(start) as (keyof BillingAddress)[]).some((f) => tidy(a[f]) !== tidy(start[f]));
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);

  const set = (f: keyof BillingAddress, v: string) => {
    setA((x) => ({ ...x, [f]: v }));
    setErrs((x) => (x[f] ? { ...x, [f]: undefined } : x));
    setFail(null);
  };

  function store(next: BillingAddress | null) {
    void run("Your billing address wasn't saved.", async () => {
      const reason = await commit(next);
      if (!reason) onDone();
      return reason;
    });
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!dirty) return;
    const found = checkAddress(a);
    setErrs(found);
    // the first refused field, in the order the form reads
    const first = (["country", "line1", "city", "postal_code"] as const).find((f) => found[f]);
    if (first) { refs[first].current?.focus(); return; }
    store(cleanAddress(a));
  }

  const err = (f: keyof BillingAddress) => (errs[f] ? `${uid}-${f}-err` : undefined);

  return (
    <form className="sp-form pf-form" onSubmit={submit} noValidate aria-labelledby={labelId}>
      {/* Country first: it decides how the rest is written, and a guest's
          browser fills the lot from it. */}
      <div className="fld">
        <label htmlFor={`${uid}-country`}>Country</label>
        <select
          id={`${uid}-country`}
          ref={refs.country}
          autoFocus
          autoComplete="billing country"
          value={a.country}
          onChange={(e) => set("country", e.target.value)}
          aria-invalid={!!errs.country || undefined}
          aria-describedby={err("country")}
        >
          <option value="">Choose a country</option>
          <optgroup label="Common">
            {COMMON_COUNTRIES.map((c) => <option key={`c-${c}`} value={c}>{countryName(c)}</option>)}
          </optgroup>
          <optgroup label="All countries">
            {options.map((o) => <option key={o.code} value={o.code}>{o.name}</option>)}
          </optgroup>
        </select>
        <FieldError id={`${uid}-country-err`} message={errs.country} />
      </div>
      <div className="fld">
        <label htmlFor={`${uid}-line1`}>Street and number</label>
        <input
          id={`${uid}-line1`}
          ref={refs.line1}
          type="text"
          autoComplete="billing street-address"
          maxLength={BILLING_MAX.line1}
          value={a.line1}
          onChange={(e) => set("line1", e.target.value)}
          aria-invalid={!!errs.line1 || undefined}
          aria-describedby={err("line1")}
        />
        <FieldError id={`${uid}-line1-err`} message={errs.line1} />
      </div>
      <div className="frow pf-frow">
        <div className="fld">
          <label htmlFor={`${uid}-city`}>Town or city</label>
          <input
            id={`${uid}-city`}
            ref={refs.city}
            type="text"
            autoComplete="billing address-level2"
            maxLength={BILLING_MAX.city}
            value={a.city}
            onChange={(e) => set("city", e.target.value)}
            aria-invalid={!!errs.city || undefined}
            aria-describedby={err("city")}
          />
          <FieldError id={`${uid}-city-err`} message={errs.city} />
        </div>
        <div className="fld">
          <label htmlFor={`${uid}-postal`}>Postal code <span className="soft">if there is one</span></label>
          <input
            id={`${uid}-postal`}
            ref={refs.postal_code}
            type="text"
            autoComplete="billing postal-code"
            autoCapitalize="characters"
            maxLength={BILLING_MAX.postal_code}
            value={a.postal_code}
            onChange={(e) => set("postal_code", e.target.value)}
            aria-invalid={!!errs.postal_code || undefined}
            aria-describedby={err("postal_code")}
          />
          <FieldError id={`${uid}-postal_code-err`} message={errs.postal_code} />
        </div>
      </div>
      {fail && <p className="ferr pf-fail" role="alert">{fail}</p>}
      <div className="pf-acts">
        <button className="btn primary pf-btn" type="submit" disabled={saving || !dirty} aria-busy={saving || undefined}>
          {saving ? "Saving…" : "Save address"}
        </button>
        <button type="button" className="sp-link" onClick={onCancel} disabled={saving}>Cancel</button>
        {/* Clearing four fields one by one to remove an address is a chore;
            this is the same save, with nothing in it. */}
        {initial && (
          <button type="button" className="sp-link pf-quiet" onClick={() => store(null)} disabled={saving}>
            Remove address
          </button>
        )}
      </div>
    </form>
  );
}

function PasswordForm({ email, onDone, onCancel, onDirty, change }: {
  email: string; onDone: () => void; onCancel: () => void; onDirty: (d: boolean) => void;
  change: (pw: string) => Promise<{ error: AuthError | null }>;
}) {
  const uid = useId();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [errs, setErrs] = useState<{ password?: string; confirm?: string }>({});
  const pwRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);
  const { saving, fail, setFail, run } = useSaving();
  const dirty = password !== "" || confirm !== "";
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const found: typeof errs = {};
    if (password.length < PASSWORD_MIN) found.password = `Use at least ${PASSWORD_MIN} characters.`;
    else if (password !== confirm) found.confirm = "These don't match. Type the new password again.";
    setErrs(found);
    if (found.password) { pwRef.current?.focus(); return; }
    if (found.confirm) { confirmRef.current?.focus(); return; }
    void run("Your password wasn't changed.", async () => {
      const { error } = await change(password);
      if (error) return passwordMessage(error);
      onDone();
      return null;
    });
  }

  return (
    <form className="sp-form pf-form" aria-label="Change password" onSubmit={submit} noValidate>
      {/* Password managers file a new password against the username beside
          it; without one they save it to nothing, or to the wrong login. */}
      <input className="sr-only" type="email" autoComplete="username" value={email} readOnly tabIndex={-1} aria-hidden="true" />
      <div className="fld">
        <label htmlFor={`${uid}-pw`}>New password</label>
        <div className="pf-pwbox">
          <input
            id={`${uid}-pw`}
            ref={pwRef}
            autoFocus
            type={show ? "text" : "password"}
            autoComplete="new-password"
            autoCapitalize="none"
            spellCheck={false}
            value={password}
            onChange={(e) => { setPassword(e.target.value); setErrs((x) => ({ ...x, password: undefined })); setFail(null); }}
            aria-invalid={!!errs.password || undefined}
            aria-describedby={[`${uid}-pw-hint`, errs.password && `${uid}-pw-err`].filter(Boolean).join(" ")}
          />
          <button
            type="button"
            className="pf-show"
            aria-pressed={show}
            aria-label={show ? "Hide password" : "Show password"}
            onClick={() => setShow((s) => !s)}
          >
            {show ? "Hide" : "Show"}
          </button>
        </div>
        <p className="sp-hint" id={`${uid}-pw-hint`}>At least {PASSWORD_MIN} characters.</p>
        <FieldError id={`${uid}-pw-err`} message={errs.password} />
      </div>
      {/* Kept although Show exists: a mistyped password here is only
          recoverable through the reset email, and that depends on mail
          getting through. */}
      <div className="fld">
        <label htmlFor={`${uid}-pw2`}>Repeat new password</label>
        <input
          id={`${uid}-pw2`}
          ref={confirmRef}
          type={show ? "text" : "password"}
          autoComplete="new-password"
          autoCapitalize="none"
          spellCheck={false}
          value={confirm}
          onChange={(e) => { setConfirm(e.target.value); setErrs((x) => ({ ...x, confirm: undefined })); setFail(null); }}
          aria-invalid={!!errs.confirm || undefined}
          aria-describedby={errs.confirm ? `${uid}-pw2-err` : undefined}
        />
        <FieldError id={`${uid}-pw2-err`} message={errs.confirm} />
      </div>
      {fail && <p className="ferr pf-fail" role="alert">{fail}</p>}
      <Actions saving={saving} submit="Change password" onCancel={onCancel} />
    </form>
  );
}

/** Signing out everywhere is not undone by a Cancel, so it asks once. */
function EverywhereConfirm({ onCancel, signOutEverywhere }: {
  onCancel: () => void; signOutEverywhere: () => Promise<{ error: AuthError | null }>;
}) {
  const uid = useId();
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState<string | null>(null);
  async function go() {
    if (busy) return;
    setBusy(true);
    setFail(null);
    const { error } = await signOutEverywhere();
    // On success the session ends and the page turns to its signed-out
    // state by itself; only a failure has anything left to say here.
    setBusy(false);
    if (error) setFail(`You're still signed in. ${authMessage(error)}`);
  }
  return (
    <div className="pf-form pf-confirm" role="group" aria-labelledby={`${uid}-h`} aria-describedby={`${uid}-d`}>
      <p id={`${uid}-h`} className="pf-confirm-h">Sign out of every device?</p>
      <p id={`${uid}-d`} className="pf-confirm-d">
        Every phone, tablet and computer signed in to this account is signed out — this one too. You can sign back in with your email.
      </p>
      {fail && <p className="ferr pf-fail" role="alert">{fail}</p>}
      <div className="pf-acts">
        <button type="button" className="btn primary pf-btn" onClick={() => void go()} disabled={busy} aria-busy={busy || undefined}>
          {busy ? "Signing out…" : "Sign out everywhere"}
        </button>
        {/* Focus lands on the way back, not on the action: a second Enter
            from the key that opened this should not end every session. */}
        <button type="button" className="sp-link" onClick={onCancel} disabled={busy} autoFocus>Cancel</button>
      </div>
    </div>
  );
}

// ── the page ────────────────────────────────────────────────────────────

export default function Profile() {
  const { openAuth } = useAuthModal();
  const { account, loading, updateProfile, updatePassword, signOut, signOutEverywhere } = useAuth();
  const uid = useId();
  const lid = (k: RowKey) => `${uid}-${k}`;

  const [open, setOpen] = useState<RowKey | null>(null);
  const [saved, setSaved] = useState<RowKey | null>(null);
  const [said, setSaid] = useState("");
  const [dirty, setDirty] = useState(false);
  const [params, setParams] = useSearchParams();
  const asked = params.get("section");
  // An unknown or missing ?section= is Personal, never an empty page.
  const active: SectionId = SECTIONS.find((s) => s.id === asked)?.id ?? "personal";
  // What the last save stored, laid over the account until the session
  // catches up. Supabase sends the updated user a beat after the save
  // resolves; without this the row would close on the OLD value and then
  // flick to the new one.
  const [over, setOver] = useState<Fields>({});
  const editBtns = useRef<Partial<Record<RowKey, HTMLButtonElement | null>>>({});

  useEffect(() => { document.title = "Your profile — Cabby's"; }, []);

  // A new account object is the session catching up (or a token refresh
  // carrying what the server holds), so the overlay is dropped for it.
  useEffect(() => { setOver({}); }, [account]);
  // A different account entirely: nothing of the last one stays open.
  useEffect(() => { setOpen(null); setSaved(null); setDirty(false); }, [account?.id]);

  // Typed-but-unsaved changes are lost to a closed tab without a word.
  // The browser's own prompt, only while there is something to lose.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // Closing a row — Cancel, or a save that landed — puts the keyboard back
  // on the Edit that opened it, rather than on <body> where the vanished
  // form left it. After the render, so the button exists again.
  const wasOpen = useRef<RowKey | null>(null);
  useEffect(() => {
    const prev = wasOpen.current;
    wasOpen.current = open;
    if (prev && !open) editBtns.current[prev]?.focus();
  }, [open]);

  // After a switch, the keyboard and screen reader land on the new
  // section's heading rather than staying on a link whose content just
  // changed under it. Not on first load: the page opens where it opens.
  const switched = useRef(false);
  useEffect(() => {
    // On a phone the pills scroll sideways; Security or Account opened by
    // its address would otherwise be marked off the edge of the screen.
    document.querySelector(".pf-index-a.on")?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    if (!switched.current) return;
    switched.current = false;
    document.getElementById(`pf-${active}-h`)?.focus({ preventScroll: true });
  }, [active]);

  function go(e: React.MouseEvent, id: SectionId) {
    e.preventDefault();
    if (id === active) return;
    // Switching unmounts the open row. A half-typed change goes only with
    // the guest's say-so — the same rule the closed-tab prompt keeps.
    if (dirty && !window.confirm("Discard the change you haven't saved?")) return;
    setOpen(null);
    setDirty(false);
    setSaved(null);
    setSaid("");
    switched.current = true;
    // replace: five tabs are not five pages, and Back should leave /profile
    setParams(id === "personal" ? {} : { section: id }, { replace: true });
  }

  const view = useMemo(
    () => (account ? { ...account, user_metadata: { ...(account.user_metadata ?? {}), ...over } } : null),
    [account, over],
  );
  const name = fullNameOf(view);
  const phone = phoneOf(view);
  const billing = billingOf(view);
  const email = account?.email ?? "";
  const receiptBilling = useMemo(() => billedTo(view, fullNameOf(view)), [view]);

  const save: Save = async (fields) => {
    const { error } = await updateProfile(fields);
    if (error) return authMessage(error);
    setOver((o) => ({ ...o, ...fields }));
    return null;
  };
  /** The whole billing object with one part changed — the stored object is
      replaced, never merged (see updateProfile). */
  const saveBilling = (part: Partial<Billing>) => save({ billing: { ...billing, ...part } });

  const edit = (k: RowKey) => () => { setOpen(k); setSaved(null); setSaid(""); };
  const cancel = () => { setOpen(null); setDirty(false); };
  const done = (k: RowKey, words: string) => () => {
    setOpen(null);
    setDirty(false);
    setSaved(k);
    setSaid(words);
  };
  const row = (k: RowKey) => ({
    k,
    labelId: lid(k),
    open: open === k,
    locked: open !== null && open !== k,
    onEdit: edit(k),
    editRef: (el: HTMLButtonElement | null) => { editBtns.current[k] = el; },
    saved: saved === k,
  });
  const formBase = (k: RowKey) => ({ labelId: lid(k), onCancel: cancel, onDirty: setDirty });

  const signedOut = !loading && !account;

  return (
    <>
      <Nav onSignIn={openAuth} />
      <main className="tp-main sp-main">
        <div className={`wrap pf-grid${signedOut ? " is-out" : ""}`}>
          <aside className="pf-side">
            <h1 className="lg-title sp-title pf-title">Your profile</h1>
            {account ? (
              <p className="pf-who">
                {name && <span className="pf-who-n">{name}</span>}
                <span className="pf-who-e">{email}</span>
              </p>
            ) : (
              !loading && <p className="sp-sub">Your details, how you pay, and how you sign in.</p>
            )}
            {account && (
              <nav className="pf-index" aria-label="Profile sections">
                <ul>
                  {SECTIONS.map((s) => (
                    <li key={s.id}>
                      <a
                        href={s.id === "personal" ? "/profile" : `/profile?section=${s.id}`}
                        className={`pf-index-a${active === s.id ? " on" : ""}`}
                        aria-current={active === s.id ? "page" : undefined}
                        onClick={(e) => go(e, s.id)}
                      >
                        {s.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
            )}
          </aside>

          {/* Signed out: say so, and the one way in. Never the empty form. */}
          {signedOut && (
            <div className="pf-signedout">
              <p className="pf-signedout-p">Sign in to see your profile.</p>
              <button type="button" className="btn primary pf-btn" onClick={openAuth}>Sign in</button>
            </div>
          )}

          {/* Resolving: the shape of the first section and nothing in it —
              no flash of the signed-out prompt before the session arrives. */}
          {loading && (
            <div className="pf-body" role="status">
              <span className="sr-only">Loading your profile…</span>
              <div className="pf-panel pf-panel-sk" aria-hidden="true">
                <span className="pf-sk pf-sk-h" /><span className="pf-sk pf-sk-f" /><span className="pf-sk pf-sk-f" />
              </div>
            </div>
          )}

          {!loading && account && (
            <div className="pf-body">
              {/* announced once, wherever focus is */}
              <p className="sr-only" role="status">{said}</p>

              {active === "personal" && (
                <Section id="personal" title="Personal details" desc="Filled in for you when you book, and how your driver reaches you.">
                  <dl className="pf-panel pf-rows">
                    <Row {...row("name")} label="Name" form={
                      <OneField {...formBase("name")} onDone={done("name", "Name saved.")} initial={name}
                        what="Your name wasn't saved."
                        check={(v) => (tidy(v).length < 2 ? "Tell us what to call you." : undefined)}
                        commit={(v) => save({ full_name: tidy(v) })}
                        input={{ type: "text", autoComplete: "name", autoCapitalize: "words" }} />
                    }>
                      <Val v={name} />
                    </Row>
                    <Row {...row("phone")} label="WhatsApp / phone" form={
                      <OneField {...formBase("phone")} onDone={done("phone", "Number saved.")} initial={phone}
                        what="Your number wasn't saved."
                        hint="With the country code. Your driver uses it to reach you."
                        // A blank number is a fair answer; a half-typed one is not.
                        check={(v) => (v.trim() && !isValidPhone(v) ? "Enter the whole number, with the country code." : undefined)}
                        commit={(v) => save({ phone: v.trim() ? normalizePhone(v) : "" })}
                        input={{ type: "tel", inputMode: "tel", autoComplete: "tel", placeholder: "+297 000 0000" }} />
                    }>
                      <Val v={phone} hint={phone ? undefined : "Add it so your driver can reach you."} />
                    </Row>
                  </dl>
                </Section>
              )}

              {active === "billing" && (
                <Section id="billing" title="Billing details" desc="Printed on your receipts. We don't send them anywhere else.">
                  <dl className="pf-panel pf-rows">
                    <Row {...row("bname")} label="Billing name" form={
                      <OneField {...formBase("bname")} onDone={done("bname", "Billing name saved.")}
                        initial={billing.name || name}
                        what="The billing name wasn't saved."
                        hint="Leave it blank to use the name on your profile."
                        check={checkName}
                        // the profile's own name is stored as "follow the profile"
                        commit={(v) => saveBilling({ name: tidy(v) === name ? "" : tidy(v) })}
                        input={{ type: "text", autoComplete: "billing name", autoCapitalize: "words", maxLength: BILLING_MAX.name }} />
                    }>
                      <Val v={billing.name || name} hint={!billing.name && name ? "Your profile name" : undefined} />
                    </Row>
                    <Row {...row("company")} label="Company" form={
                      <OneField {...formBase("company")} onDone={done("company", "Company saved.")} initial={billing.company}
                        what="Your company name wasn't saved."
                        hint="Only if the trip is billed to a business."
                        check={checkCompany}
                        commit={(v) => saveBilling({ company: tidy(v) })}
                        input={{ type: "text", autoComplete: "organization", maxLength: BILLING_MAX.company }} />
                    }>
                      <Val v={billing.company} none="None" />
                    </Row>
                    <Row {...row("tax")} label="Tax or VAT ID" form={
                      <OneField {...formBase("tax")} onDone={done("tax", "Tax ID saved.")} initial={billing.tax_id}
                        what="Your tax ID wasn't saved."
                        hint="Written exactly as your tax office gives it."
                        check={checkTaxId}
                        commit={(v) => saveBilling({ tax_id: tidy(v) })}
                        input={{ type: "text", autoComplete: "off", autoCapitalize: "characters", spellCheck: false, maxLength: BILLING_MAX.tax_id }} />
                    }>
                      <Val v={billing.tax_id} none="None" />
                    </Row>
                    <Row {...row("address")} label="Billing address" form={
                      <AddressForm {...formBase("address")} onDone={done("address", "Billing address saved.")}
                        initial={billing.address}
                        commit={(a) => saveBilling({ address: a })} />
                    }>
                      {billing.address ? (
                        <address className="pf-v pf-addr">
                          {addressLines(billing.address).map((l, i) => <span key={i}>{l}</span>)}
                        </address>
                      ) : <Val v="" />}
                    </Row>
                    <Row {...row("bemail")} label="Billing email" form={
                      <OneField {...formBase("bemail")} onDone={done("bemail", "Billing email saved.")}
                        initial={billing.email || email}
                        what="The billing email wasn't saved."
                        hint="Printed on receipts. Booking emails still go to the address you give when you book."
                        check={checkEmail}
                        // the sign-in email is stored as "follow the sign-in email"
                        commit={(v) => saveBilling({ email: v.trim().toLowerCase() === email.toLowerCase() ? "" : v.trim() })}
                        input={{ type: "email", inputMode: "email", autoComplete: "email", autoCapitalize: "none", spellCheck: false }} />
                    }>
                      <Val v={billing.email || email} hint={!billing.email ? "Your sign-in email" : undefined} />
                    </Row>
                  </dl>
                </Section>
              )}

              {active === "payments" && (
                <Section id="payments" title="Payments" desc="How you pay, and what you've paid.">
                  <div className="pf-panel">
                    <h3 className="pf-sub-h">How you pay</h3>
                    {/* A list of one, so saved cards slot in beside it when
                        Cabby's has somewhere to keep them — today nothing
                        does, and no Add card is offered for a card that
                        could not be kept. */}
                    <ul className="pf-methods">
                      <li className="pf-method">
                        {/* The set has no cash glyph, and a tick read as "done". A dollar
                            sign is what the guest is asked to bring. */}
                        <span className="sp-way-ic pf-method-ic" aria-hidden="true">
                          {CARD_ENABLED ? <Icon name="card" size={20} /> : "$"}
                        </span>
                        {CARD_ENABLED ? (
                          <span className="pf-method-t">
                            <span className="pf-method-n">By card, each time you book</span>
                            <span className="pf-method-d">
                              Your card number goes straight to Stripe, our payment provider. Cabby&rsquo;s never sees it, and no card is saved here.
                            </span>
                          </span>
                        ) : (
                          <span className="pf-method-t">
                            <span className="pf-method-n">In cash, to your driver</span>
                            <span className="pf-method-d">
                              At the end of each ride, in US dollars or Aruban florins. Nothing is charged online.
                            </span>
                          </span>
                        )}
                      </li>
                    </ul>

                    <h3 className="pf-sub-h pf-sub-h-2">Payment history</h3>
                    <PaymentHistory accountId={account.id} billing={receiptBilling} />
                  </div>
                </Section>
              )}

              {active === "security" && (
                <Section id="security" title="Security" desc="How you sign in, and where you're signed in.">
                  <dl className="pf-panel pf-rows">
                    <Row k="email" labelId={`${uid}-email`} label="Email">
                      <span className="pf-v">{email}</span>
                      <span className="pf-v-hint">
                        To change it, <Link to={supportHref()}>contact support</Link>.
                      </span>
                    </Row>
                    <Row {...row("password")} label="Password" action="Change" savedWord="Changed" form={
                      <PasswordForm email={email} onCancel={cancel} onDirty={setDirty}
                        onDone={done("password", "Password changed.")} change={updatePassword} />
                    }>
                      <span className="pf-v pf-dots"><span aria-hidden="true">••••••••</span><span className="sr-only">Set</span></span>
                    </Row>
                    <Row {...row("everywhere")} label="Devices" action="Sign out of all devices" named={false} form={
                      <EverywhereConfirm onCancel={cancel} signOutEverywhere={signOutEverywhere} />
                    }>
                      <span className="pf-v-hint pf-v-hint-solo">Lost a phone, or signed in somewhere public?</span>
                    </Row>
                  </dl>
                </Section>
              )}

              {active === "account" && (
                <Section id="account" title="Account" desc="Your trips, help when you need it, and leaving.">
                  <div className="pf-panel">
                    <nav aria-label="Your account">
                      <ul className="sp-ways pf-ways">
                        <li>
                          <Link className="sp-way pf-way" to="/trips">
                            <span className="sp-way-ic" aria-hidden="true"><Icon name="plane" size={20} /></span>
                            <span className="sp-way-txt">
                              <span className="sp-way-n">My trips</span>
                              <span className="sp-way-d">Every booking, with its receipt.</span>
                            </span>
                            <span className="sp-way-go pf-way-go" aria-hidden="true"><Icon name="chevron-left" size={18} /></span>
                          </Link>
                        </li>
                        <li>
                          <Link className="sp-way pf-way" to="/support">
                            <span className="sp-way-ic" aria-hidden="true"><Icon name="chat" size={20} /></span>
                            <span className="sp-way-txt">
                              <span className="sp-way-n">Contact support</span>
                              <span className="sp-way-d">WhatsApp, email or a message.</span>
                            </span>
                            <span className="sp-way-go pf-way-go" aria-hidden="true"><Icon name="chevron-left" size={18} /></span>
                          </Link>
                        </li>
                      </ul>
                      <button className="sp-link pf-out" type="button" onClick={() => void signOut()}>Sign out</button>
                    </nav>

                    {/* A request, not a button that deletes. Nothing in this
                        project can remove an account, and the trips on it
                        may still be open — so it opens the support form on
                        its catch-all topic (there is no account topic for
                        guests, and adding one is a database change) and says
                        plainly that a person handles it. */}
                    <div className="pf-leave">
                      <p className="pf-leave-h">Delete your account</p>
                      <p className="pf-leave-d">
                        Ask us and our team will close it. Nothing is deleted from this page.
                      </p>
                      <Link className="sp-link" to={supportHref({ topic: "other" })}>Ask to delete my account</Link>
                    </div>
                  </div>
                </Section>
              )}
            </div>
          )}
        </div>
      </main>
      <Footer />
    </>
  );
}
