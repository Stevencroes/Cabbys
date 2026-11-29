// ── Quick answers, before anybody has to ask ───────────────────────────
//
// Most of what reaches a support inbox is a question the site already
// answers, on a page the guest never scrolled to: where do I meet the
// driver, what if the flight is late, can I cancel. So /support answers
// them where the guest already is — the FAQ's own words (lib/faq.ts),
// never a second set written for this page, and nothing the FAQ does not
// say. A question with no approved answer (luggage, refund timings) is
// not here, rather than answered by a developer's guess; the form is.
//
// Closed by default, one open at a time, the same disclosure the landing
// FAQ uses (.fitem / .fq / .fa): a button with aria-expanded, a named
// region that the closed state hides from assistive tech. On this page
// the list has to sit above the form on a phone without pushing it out
// of reach, so the questions are set compact — see .sp-qa in globals.css.
import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { SUPPORT_ANSWERS, type FaqId } from "../../lib/faq";
import { LEGAL } from "../../lib/legal";

export default function QuickAnswers({ signedIn }: { signedIn: boolean }) {
  const uid = useId();
  const [open, setOpen] = useState(-1);

  // Where an answer points somewhere, the way there — but only to a place
  // that exists for this visitor. My trips only for an account that has
  // one to show; the cancellation policy only once its page publishes the
  // policy, because until then that page says "being finalised" and a link
  // promising the policy would land on its absence.
  function followUp(id: FaqId, tabbable: boolean) {
    if (id !== "cancel") return null;
    const tab = tabbable ? undefined : -1;
    const policy = LEGAL.cancellation.published;
    if (!signedIn && !policy) return null;
    return (
      <div className="sp-qa-more">
        {signedIn && <Link to="/trips" tabIndex={tab}>Open My trips</Link>}
        {policy && <Link to={LEGAL.cancellation.path} tabIndex={tab}>Read the cancellation policy</Link>}
      </div>
    );
  }

  return (
    <section className="sp-qa" aria-labelledby={`${uid}-h`}>
      <h2 id={`${uid}-h`} className="sp-h2">Quick answers</h2>
      <div className="sp-qa-list">
        {SUPPORT_ANSWERS.map((item, i) => {
          const isOpen = open === i;
          const qid = `${uid}-q-${item.id}`;
          const aid = `${uid}-a-${item.id}`;
          return (
            <div className={`fitem${isOpen ? " open" : ""}`} key={item.id}>
              <h3 className="sp-qa-q">
                <button
                  type="button"
                  className="fq"
                  id={qid}
                  aria-expanded={isOpen}
                  aria-controls={aid}
                  onClick={() => setOpen(isOpen ? -1 : i)}
                >
                  <span className="qt">{item.q}</span>
                  <span className="qi" aria-hidden="true">+</span>
                </button>
              </h3>
              {/* aria-hidden keeps a closed answer out of the reading
                  order; the follow-up link inside it also leaves the Tab
                  order, or a keyboard user would land on a link they
                  cannot see. */}
              <div className="fa" id={aid} role="region" aria-labelledby={qid} aria-hidden={!isOpen}>
                <div className="fa-in">
                  <p>{item.a}</p>
                  {followUp(item.id, isOpen)}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
