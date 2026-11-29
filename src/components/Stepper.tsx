// A count with a − and a + either side of it.
//
// The buttons used to be named "−" and "+" and nothing else, and the
// "Guests" label above them was a <label> pointing at no control. A screen
// reader walking the party row heard "minus, button; 2; plus, button" three
// times over with no word for what was being counted, and a changed count
// was never announced. Now the row is a group named by its own label, each
// button says what it does to what ("Add a guest"), and the number is a
// polite live region, so pressing + is heard as the new count.
import { useId } from "react";

interface StepperProps {
  value: number;
  min: number;
  max?: number;
  onChange: (next: number) => void;
  testId?: string;
  /** The visible label, rendered above the control and naming the group. */
  label: string;
  /** What one step adds or removes, for the buttons' names: "guest" gives
      "Add a guest" / "Remove a guest". */
  unit: string;
}

export default function Stepper({ value, min, max, onChange, testId, label, unit }: StepperProps) {
  const labelId = useId();
  const atMin = value <= min;
  const atMax = max !== undefined && value >= max;
  const article = /^[aeiou]/i.test(unit) ? "an" : "a";

  return (
    <div className="stw" role="group" aria-labelledby={labelId}>
      <span className="stw-l" id={labelId}>{label}</span>
      <div className="stepper">
        <button
          type="button"
          aria-label={`Remove ${article} ${unit}`}
          disabled={atMin}
          onClick={() => !atMin && onChange(value - 1)}
        >
          −
        </button>
        <span className="num" data-testid={testId} aria-live="polite">{value}</span>
        <button
          type="button"
          aria-label={`Add ${article} ${unit}`}
          disabled={atMax}
          onClick={() => !atMax && onChange(value + 1)}
        >
          +
        </button>
      </div>
    </div>
  );
}
