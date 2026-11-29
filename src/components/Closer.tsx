import { SplitHeading } from "./motion";
import { useStartBooking } from "../booking/useStartBooking";

export default function Closer() {
  const startBooking = useStartBooking();
  return (
    <section className="closer">
      <div className="wrap">
        {/* The same step as the hero headline, on purpose. This is the
            second time the page asks for the booking and the first time it
            asked is the only thing it has to feel like. */}
        <SplitHeading
          step={0.045}
          parts={[{ text: "Your car is " }, { text: "already waiting.", em: true }]}
        />
        {/* No tagline between the line and the button. "Cabby's · Sent for
            you · Aruba" stood here in spaced capitals: the wordmark and the
            slogan the footer carries a few lines down, and the island the
            hero named first — three repeats said between the ask and the
            button that answers it. */}
        <button type="button" className="cbtn rise" onClick={() => startBooking()}>
          Book your transfer
        </button>
      </div>
    </section>
  );
}
