"use client";
import { useId } from "react";
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { ENTRY_TYPES, ENTRY_TYPE_LABELS, type EntryType } from "@/lib/entryType";
import { formatSignedINR } from "@/lib/money";

/** Spent / Received switch. Native radios, so arrow keys and screen readers just work. */
export const EntryTypeToggle = ({
  value,
  onChange,
}: {
  value: EntryType;
  onChange: (type: EntryType) => void;
}) => {
  const name = useId();
  return (
    <fieldset className="grid grid-cols-2 gap-1 rounded-lg border border-input p-1">
      <legend className="sr-only">Type</legend>
      {ENTRY_TYPES.map((type) => {
        const Icon = type === "income" ? ArrowDownLeft : ArrowUpRight;
        return (
          <label
            key={type}
            className="relative flex cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
          >
            <input
              type="radio"
              name={name}
              value={type}
              checked={value === type}
              onChange={() => onChange(type)}
              className="sr-only"
            />
            <Icon className="h-4 w-4" aria-hidden />
            {ENTRY_TYPE_LABELS[type]}
          </label>
        );
      })}
    </fieldset>
  );
};

/** Amount with its direction as a sign, a colour and screen-reader text (never colour alone). */
export const EntryAmount = ({ type, amount }: { type: EntryType; amount: string }) => (
  <span className={type === "income" ? "text-emerald-700 dark:text-emerald-400" : undefined}>
    <span className="sr-only">{ENTRY_TYPE_LABELS[type]} </span>
    {formatSignedINR(amount, type)}
  </span>
);
