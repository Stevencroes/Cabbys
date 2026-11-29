// ── The ways to reach us, as a short list of equals ─────────────────────
//
// Replaces the boxed "Waiting for your driver right now?" card, the
// quick-answers accordion, "Find your booking" and "Other ways to reach
// us" — four sections, each with its own heading, which together read as
// a checklist rather than a page (owner, Nov 2026: "more professionally
// done… minimalistic and high quality"). What survives is what a contact
// page is for: the channels, set as rows of the same weight, with the
// form beside them as the third.
//
// The urgent route still has to win at a glance, so WhatsApp is first and
// its disc is the one filled with the sheen; its line names the moment it
// is for. No alarm box: order and the one accent carry it.
//
// Only channels that work are offered. WhatsApp appears when
// VITE_WHATSAPP_NUMBER is set (src/lib/whatsapp.ts). Email is never
// presented as the fast one — without WhatsApp, the urgent instruction is
// the URGENT-subject line under the list, as it was before.
import { Link } from "react-router-dom";
import Icon from "../Icon";
import { whatsappLink } from "../../lib/whatsapp";
import { SUPPORT_EMAIL, askAnything, askWhereIsMyDriver } from "../../lib/support";
import type { SupportRole } from "../../lib/supportRequest";

export default function ContactWays({ role, bookingRef }: { role: SupportRole; bookingRef?: string }) {
  const driver = role === "driver";
  const wa = whatsappLink(driver ? askAnything() : askWhereIsMyDriver(bookingRef));

  return (
    <div className="sp-ways-wrap">
      <ul className="sp-ways" aria-label="Ways to reach us">
        {wa && (
          <li>
            <a className="sp-way" href={wa} target="_blank" rel="noopener noreferrer">
              <span className="sp-way-ic is-now" aria-hidden="true"><Icon name="chat" size={20} /></span>
              <span className="sp-way-txt">
                <span className="sp-way-n">WhatsApp</span>
                <span className="sp-way-d">
                  {driver ? "Something happening on a ride? Message us now." : "Waiting for your driver? Message us now."}
                </span>
              </span>
              <span className="sp-way-go" aria-hidden="true"><Icon name="arrow-up-right" size={18} /></span>
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </li>
        )}
        <li>
          <a className="sp-way" href={`mailto:${SUPPORT_EMAIL}`}>
            <span className="sp-way-ic" aria-hidden="true"><Icon name="mail" size={20} /></span>
            <span className="sp-way-txt">
              <span className="sp-way-n">Email</span>
              <span className="sp-way-d sp-way-addr">{SUPPORT_EMAIL}</span>
            </span>
            <span className="sp-way-go" aria-hidden="true"><Icon name="arrow-up-right" size={18} /></span>
          </a>
        </li>
      </ul>

      {!wa && (
        // No number configured: no fast lane to offer, and listing email
        // as one would be the promise this page exists not to make.
        <p className="sp-ways-note">
          Waiting for your driver?{" "}
          <a href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("URGENT")}`}>Email us with URGENT in the subject</a>{" "}
          and say where you are.
        </p>
      )}

      {/* The FAQ's answers used to be repeated here as an accordion — a
          second copy of the home page's section. One link to the real
          one instead. Guests only: a driver has no use for "how do I pay?". */}
      {!driver && (
        <p className="sp-ways-note">
          Flight delays, paying and cancelling are covered in the <Link to="/#faq">FAQ</Link>.
        </p>
      )}
    </div>
  );
}
