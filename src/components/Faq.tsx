import { useState } from "react";
import { whatsappLink } from "../lib/whatsapp";
import { askAnything, SUPPORT_EMAIL } from "../lib/support";
import { FAQ_ITEMS } from "../lib/faq";

/* The answers themselves live in lib/faq.ts, which /support links to —
   see the note there for why there is one copy and why it is six. */
const ITEMS = FAQ_ITEMS;

export default function Faq() {
  // One at a time: opening a question closes whichever was open, so the
  // section never grows into a wall of prose. -1 is "all closed".
  const [open, setOpen] = useState(0);
  const wa = whatsappLink(askAnything());
  return (
    <section id="faq">
      <div className="faq flow">
        <div className="inner">
          {/* Said as a host would: what the guest might wonder is already
              handled. "The honest answers / What you're actually worried
              about" implied answers elsewhere were not honest, and named a
              worry before the guest had one. No "Good to know" eyebrow over
              it any more (see SECTION HEADINGS in globals.css), and no
              word-by-word reveal: the band arrives once, as .flow above. */}
          <h2 className="sec">A few things, already <em>taken care of.</em></h2>
          {/* Not a .stagger: six questions fading in one after another,
              inside a band that was itself fading in, kept the list
              moving for over a second — under the eye of someone who came
              here, from the nav, to read it. */}
          <div className="flist">
            {ITEMS.map((item, i) => {
              const isOpen = open === i;
              const id = `faq-a-${i}`;
              // The region needs a name or it lands in the landmark list as
              // an anonymous "region" — six of them, in a row, saying nothing.
              // The question is its name, so the button carries the id.
              const qid = `faq-q-${i}`;
              return (
                <div className={`fitem${isOpen ? " open" : ""}`} key={item.q}>
                  <button
                    type="button"
                    className="fq"
                    id={qid}
                    aria-expanded={isOpen}
                    aria-controls={id}
                    onClick={() => setOpen(isOpen ? -1 : i)}
                  >
                    <span className="qt">{item.q}</span>
                    <span className="qi" aria-hidden="true">+</span>
                  </button>
                  {/* Three boxes, not one, because the open/close is animated
                      on grid-template-rows: .fa is the 0fr -> 1fr track,
                      .fa-in is the clip that the track squeezes, and the <p>
                      keeps its own margin inside the clip. Collapsing these
                      into one element gives the margin nothing to be inside
                      of, and a closed item keeps 22px of height. */}
                  <div className="fa" id={id} role="region" aria-labelledby={qid} aria-hidden={!isOpen}>
                    <div className="fa-in"><p>{item.a}</p></div>
                  </div>
                </div>
              );
            })}
          </div>
          {/* The answers and then nothing. A guest whose question was not
              among them had no way out of the one section built for what
              they are worried about — and two of these answers (changes,
              cancellations) are the kind that produce a follow-up by
              design. Deliberately quiet: a way out for the few, not a
              second call to action arguing with the booking card. */}
          <p className="fmore">
            Have another question?{" "}
            {wa && (
              <>
                <a href={wa} target="_blank" rel="noreferrer">Message us on WhatsApp</a>
                {" or "}
              </>
            )}
            <a href={`mailto:${SUPPORT_EMAIL}`}>email us</a> — a person answers.
            {/* "not a form" was true until /support existed. The form is
                read by the same person, and for a trip that has already
                gone wrong it is the one that keeps the booking attached.
                Named "Contact support" like the nav and the footer: this
                said "Tell us what happened", the footer "Report a
                problem", for the one page — three names for one place
                reads as three places. */}
            {" "}Something gone wrong with a trip? <a href="/support">Contact support</a>.
          </p>
        </div>
      </div>
    </section>
  );
}
