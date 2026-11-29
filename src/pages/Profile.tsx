// ── /profile — the guest's account page ─────────────────────────────────
//
// Drawn as /support is, so the two account pages read as one product.
// The first version stacked an avatar block, two boxed cards with italic
// serif headings, a paragraph of explanation in each and an uppercase
// SIGN OUT — the same "many headed boxes" the owner turned down on
// /support (Nov 2026). Now there are three parts:
//
//   1. one heading and one line saying what this page is for;
//   2. one panel: the name and number the booking form fills in, then
//      — under a hairline — how you sign in: the email (read only) and
//      the password, which opens only when asked for;
//   3. the ways on from here as /support's hairline rows (My trips,
//      Contact support), and Sign out under them, quiet.
//
// On a desk 1 and 3 sit left and the panel right; on a phone the panel
// follows the heading, because editing is what someone came here to do.
//
// Name and number live in user_metadata rather than a table of their
// own. The account holder is the only writer and the only reader, nothing
// downstream trusts them, and it means no migration to run before this
// page works.
//
// The email is shown, never offered for editing: useAuth has no way to
// change it, and a field the backend will refuse is worse than none. The
// line under it says how to get it changed.
import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import Nav from "../components/Nav";
import Footer from "../components/Footer";
import Icon from "../components/Icon";
import FieldError from "../components/booking/FieldError";
import { useAuthModal } from "../components/auth/AuthModal";
import { PASSWORD_MIN, authMessage, useAuth } from "../booking/useAuth";
import { fullNameOf, phoneOf } from "../lib/displayName";
import { isValidPhone, normalizePhone } from "../lib/contact";

type DetailsErrors = { name?: string; phone?: string };
type PasswordErrors = { password?: string; confirm?: string };
type AuthError = { message?: string; code?: string; status?: number };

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

export default function Profile() {
  const { openAuth } = useAuthModal();
  const { account, loading, updateProfile, updatePassword, signOut } = useAuth();
  const uid = useId();

  // ── your details ──
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [detailsErr, setDetailsErr] = useState<DetailsErrors>({});
  const [detailsFail, setDetailsFail] = useState<string | null>(null);
  const [savingDetails, setSavingDetails] = useState(false);
  const [detailsSaved, setDetailsSaved] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);

  // ── password ──
  const [pwOpen, setPwOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [pwErr, setPwErr] = useState<PasswordErrors>({});
  const [pwFail, setPwFail] = useState<string | null>(null);
  const [savingPw, setSavingPw] = useState(false);
  const [pwSaved, setPwSaved] = useState(false);
  const pwRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);
  const pwToggleRef = useRef<HTMLButtonElement>(null);

  // Fill the form once the session resolves, and follow the account when
  // it changes under us — but never over a field the guest is editing.
  // Supabase hands back a NEW user object on every token refresh (hourly,
  // and on returning to the tab), and refilling on each one wiped a
  // half-typed number without a word. A field still showing what was last
  // filled in takes the new value; one that was edited keeps the edit.
  // A different account entirely (signed out, back in as someone else)
  // resets both.
  const filled = useRef<{ id?: string; name: string; phone: string }>({ name: "", phone: "" });
  useEffect(() => {
    const prev = filled.current;
    const next = { id: account?.id, name: fullNameOf(account), phone: phoneOf(account) };
    const same = prev.id === next.id;
    setName((n) => (!same || n === prev.name ? next.name : n));
    setPhone((p) => (!same || p === prev.phone ? next.phone : p));
    filled.current = next;
  }, [account]);

  useEffect(() => { document.title = "Your profile — Cabby's"; }, []);

  const detailsDirty =
    account !== null &&
    (name.trim().replace(/\s+/g, " ") !== fullNameOf(account) ||
      (phone.trim() ? normalizePhone(phone) : "") !== phoneOf(account));
  const pwDirty = pwOpen && (password !== "" || confirm !== "");

  // Typed-but-unsaved changes are lost to a closed tab without a word.
  // The browser's own prompt, only while there is something to lose.
  useEffect(() => {
    if (!detailsDirty && !pwDirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [detailsDirty, pwDirty]);

  function editName(v: string) {
    setName(v);
    setDetailsErr((e) => (e.name ? { ...e, name: undefined } : e));
    setDetailsFail(null);
    setDetailsSaved(false);
  }
  function editPhone(v: string) {
    setPhone(v);
    setDetailsErr((e) => (e.phone ? { ...e, phone: undefined } : e));
    setDetailsFail(null);
    setDetailsSaved(false);
  }

  async function saveDetails(e: React.FormEvent) {
    e.preventDefault();
    if (savingDetails || !detailsDirty) return;
    setDetailsFail(null);
    setDetailsSaved(false);
    const found: DetailsErrors = {};
    if (name.trim().length < 2) found.name = "Tell us what to call you.";
    // A blank number is a fair answer; a half-typed one is not.
    if (phone.trim() && !isValidPhone(phone)) found.phone = "Enter the whole number, with the country code.";
    setDetailsErr(found);
    if (found.name) { nameRef.current?.focus(); return; }
    if (found.phone) { phoneRef.current?.focus(); return; }

    const clean = { full_name: name.trim().replace(/\s+/g, " "), phone: phone.trim() ? normalizePhone(phone) : "" };
    setSavingDetails(true);
    const { error } = await updateProfile(clean);
    setSavingDetails(false);
    // "Saved" only when the server said so. A guest told their number is
    // on file when it is not finds out at arrivals.
    if (error) { setDetailsFail(`Your details weren't saved. ${authMessage(error)}`); return; }
    // show what was stored, tidied, rather than what was typed
    setName(clean.full_name);
    setPhone(clean.phone);
    setDetailsSaved(true);
  }

  function openPassword() {
    setPwOpen(true);
    setPwSaved(false);
  }
  function closePassword() {
    setPwOpen(false);
    setPassword("");
    setConfirm("");
    setShowPw(false);
    setPwErr({});
    setPwFail(null);
  }

  // Opening puts the cursor in the field that just appeared; closing —
  // Cancel or a change that landed — puts the keyboard back on the
  // control that opened it, rather than on <body> where the vanished
  // form left it. After the render, so the element exists (a
  // requestAnimationFrame here was skipped in a background tab).
  // Keyed on a change of pwOpen, not on mount, or the page would open with
  // focus on "Change".
  const pwWasOpen = useRef(pwOpen);
  useEffect(() => {
    if (pwWasOpen.current === pwOpen) return;
    pwWasOpen.current = pwOpen;
    if (pwOpen) pwRef.current?.focus();
    else pwToggleRef.current?.focus();
  }, [pwOpen]);

  async function savePassword(e: React.FormEvent) {
    e.preventDefault();
    if (savingPw) return;
    setPwFail(null);
    const found: PasswordErrors = {};
    if (password.length < PASSWORD_MIN) found.password = `Use at least ${PASSWORD_MIN} characters.`;
    else if (password !== confirm) found.confirm = "These don't match. Type the new password again.";
    setPwErr(found);
    if (found.password) { pwRef.current?.focus(); return; }
    if (found.confirm) { confirmRef.current?.focus(); return; }

    setSavingPw(true);
    const { error } = await updatePassword(password);
    setSavingPw(false);
    if (error) { setPwFail(passwordMessage(error)); return; }
    closePassword();
    setPwSaved(true);
  }

  const err = (f: string) => `${uid}-err-${f}`;
  const describe = (...ids: (string | false | undefined)[]) => ids.filter(Boolean).join(" ") || undefined;

  return (
    <>
      <Nav onSignIn={openAuth} />
      <main className="tp-main sp-main">
        <div className={`wrap pf-grid${!loading && !account ? " is-out" : ""}`}>
          <div className="pf-intro">
            <h1 className="lg-title sp-title">Your profile</h1>
            <p className="sp-sub">The name and number we fill in when you book.</p>
          </div>

          {/* Signed out: say so, and the one way in. Never the empty form. */}
          {!loading && !account && (
            <div className="pf-signedout">
              <p className="pf-signedout-p">Sign in to see your profile.</p>
              <button type="button" className="btn primary pf-btn" onClick={openAuth}>Sign in</button>
            </div>
          )}

          {/* Resolving: the panel's shape and nothing in it — no flash of
              the signed-out prompt before the session arrives. */}
          {loading && (
            <section className="sp-panel pf-panel" role="status">
              <span className="sr-only">Loading your profile…</span>
              <span className="pf-sk pf-sk-h" aria-hidden="true" />
              <span className="pf-sk pf-sk-l" aria-hidden="true" />
              <span className="pf-sk pf-sk-f" aria-hidden="true" />
              <span className="pf-sk pf-sk-l" aria-hidden="true" />
              <span className="pf-sk pf-sk-f" aria-hidden="true" />
            </section>
          )}

          {!loading && account && (
            <>
              <section className="sp-panel pf-panel" aria-labelledby={`${uid}-h`}>
                <h2 id={`${uid}-h`} className="sp-panel-h">Your details</h2>
                <form className="sp-form" onSubmit={(e) => void saveDetails(e)} noValidate>
                  <div className="fld">
                    <label htmlFor="pf-name">Name</label>
                    <input
                      id="pf-name"
                      ref={nameRef}
                      type="text"
                      autoComplete="name"
                      autoCapitalize="words"
                      value={name}
                      onChange={(e) => editName(e.target.value)}
                      aria-invalid={!!detailsErr.name || undefined}
                      aria-describedby={detailsErr.name ? err("name") : undefined}
                    />
                    <FieldError id={err("name")} message={detailsErr.name} />
                  </div>
                  <div className="fld">
                    <label htmlFor="pf-phone">WhatsApp / phone</label>
                    <input
                      id="pf-phone"
                      ref={phoneRef}
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      placeholder="+297 000 0000"
                      value={phone}
                      onChange={(e) => editPhone(e.target.value)}
                      aria-invalid={!!detailsErr.phone || undefined}
                      aria-describedby={describe(`${uid}-phone-hint`, detailsErr.phone && err("phone"))}
                    />
                    <p className="sp-hint" id={`${uid}-phone-hint`}>Your driver uses it to reach you.</p>
                    <FieldError id={err("phone")} message={detailsErr.phone} />
                  </div>

                  {detailsFail && <p className="ferr pf-fail" role="alert">{detailsFail}</p>}
                  <div className="pf-acts">
                    {/* Inert until something changed — saving what is
                        already saved would only produce a "Saved" that
                        means nothing. */}
                    <button
                      className="btn primary pf-btn"
                      type="submit"
                      disabled={savingDetails || !detailsDirty}
                      aria-busy={savingDetails || undefined}
                    >
                      {savingDetails ? "Saving…" : "Save details"}
                    </button>
                    <p className="pf-saved" role="status">
                      {detailsSaved && <><span aria-hidden="true"><Icon name="check" size={16} /></span> Saved</>}
                    </p>
                  </div>
                </form>

                <div className="pf-signin">
                  <h2 className="pf-signin-h">Signing in</h2>
                  <dl className="pf-facts">
                    <div className="pf-row">
                      <dt>Email</dt>
                      <dd>
                        <span className="pf-email">{account.email}</span>
                        <span className="sp-hint pf-row-hint">
                          To change it, <Link to="/support">contact support</Link>.
                        </span>
                      </dd>
                    </div>
                    {/* While the fields are open they are the password row;
                        a "Password" label over a "New password" label would
                        say the same thing twice. */}
                    {!pwOpen && (
                      <div className="pf-row">
                        <dt>Password</dt>
                        <dd className="pf-pwrow">
                          <button ref={pwToggleRef} type="button" className="sp-link" onClick={openPassword}>
                            Change
                          </button>
                          {pwSaved && (
                            <span className="pf-saved" aria-hidden="true">
                              <Icon name="check" size={16} /> Changed
                            </span>
                          )}
                        </dd>
                      </div>
                    )}
                  </dl>
                  {/* announced once, wherever focus is */}
                  <p className="sr-only" role="status">{pwSaved ? "Password changed." : ""}</p>

                  {pwOpen && (
                    <form
                      className="sp-form pf-pw"
                      aria-label="Change password"
                      onSubmit={(e) => void savePassword(e)}
                      noValidate
                    >
                      {/* Password managers file a new password against the
                          username beside it; without one they save it to
                          nothing, or to the wrong login. */}
                      <input
                        className="sr-only"
                        type="email"
                        autoComplete="username"
                        value={account.email ?? ""}
                        readOnly
                        tabIndex={-1}
                        aria-hidden="true"
                      />
                      <div className="fld">
                        <label htmlFor="pf-pw">New password</label>
                        <div className="pf-pwbox">
                          <input
                            id="pf-pw"
                            ref={pwRef}
                            type={showPw ? "text" : "password"}
                            autoComplete="new-password"
                            autoCapitalize="none"
                            spellCheck={false}
                            value={password}
                            onChange={(e) => {
                              setPassword(e.target.value);
                              setPwErr((x) => (x.password ? { ...x, password: undefined } : x));
                              setPwFail(null);
                            }}
                            aria-invalid={!!pwErr.password || undefined}
                            aria-describedby={describe(`${uid}-pw-hint`, pwErr.password && err("password"))}
                          />
                          <button
                            type="button"
                            className="pf-show"
                            aria-pressed={showPw}
                            aria-label={showPw ? "Hide password" : "Show password"}
                            onClick={() => setShowPw((s) => !s)}
                          >
                            {showPw ? "Hide" : "Show"}
                          </button>
                        </div>
                        <p className="sp-hint" id={`${uid}-pw-hint`}>At least {PASSWORD_MIN} characters.</p>
                        <FieldError id={err("password")} message={pwErr.password} />
                      </div>
                      {/* Kept although Show exists: a mistyped password
                          here is only recoverable through the reset email,
                          and that depends on mail getting through. */}
                      <div className="fld">
                        <label htmlFor="pf-pw2">Repeat new password</label>
                        <input
                          id="pf-pw2"
                          ref={confirmRef}
                          type={showPw ? "text" : "password"}
                          autoComplete="new-password"
                          autoCapitalize="none"
                          spellCheck={false}
                          value={confirm}
                          onChange={(e) => {
                            setConfirm(e.target.value);
                            setPwErr((x) => (x.confirm ? { ...x, confirm: undefined } : x));
                            setPwFail(null);
                          }}
                          aria-invalid={!!pwErr.confirm || undefined}
                          aria-describedby={pwErr.confirm ? err("confirm") : undefined}
                        />
                        <FieldError id={err("confirm")} message={pwErr.confirm} />
                      </div>
                      {pwFail && <p className="ferr pf-fail" role="alert">Your password wasn't changed. {pwFail}</p>}
                      <div className="pf-acts">
                        <button
                          className="btn primary pf-btn"
                          type="submit"
                          disabled={savingPw}
                          aria-busy={savingPw || undefined}
                        >
                          {savingPw ? "Saving…" : "Change password"}
                        </button>
                        <button type="button" className="sp-link" onClick={closePassword}>Cancel</button>
                      </div>
                    </form>
                  )}
                </div>
              </section>

              <nav className="pf-more" aria-label="Your account">
                <ul className="sp-ways">
                  <li>
                    <Link className="sp-way pf-way" to="/trips">
                      <span className="sp-way-ic" aria-hidden="true"><Icon name="plane" size={20} /></span>
                      <span className="sp-way-n">My trips</span>
                      <span className="sp-way-go pf-way-go" aria-hidden="true"><Icon name="chevron-left" size={18} /></span>
                    </Link>
                  </li>
                  <li>
                    <Link className="sp-way pf-way" to="/support">
                      <span className="sp-way-ic" aria-hidden="true"><Icon name="chat" size={20} /></span>
                      <span className="sp-way-n">Contact support</span>
                      <span className="sp-way-go pf-way-go" aria-hidden="true"><Icon name="chevron-left" size={18} /></span>
                    </Link>
                  </li>
                </ul>
                <button className="sp-link pf-out" type="button" onClick={() => void signOut()}>
                  Sign out
                </button>
              </nav>
            </>
          )}
        </div>
      </main>
      <Footer />
    </>
  );
}
