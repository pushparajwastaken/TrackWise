"use client";
import type { Ref } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CATEGORY_PLACEHOLDER, categoriesFor } from "@/lib/categories";
import type { EntryType } from "@/lib/entryType";

type Props = {
  /** Decides which categories are offered. */
  type: EntryType;
  id?: string;
  value: string;
  onChange: (value: string) => void;
  /**
   * Fires when the list opens/closes. Radix only reports onChange when the
   * value differs, so re-picking the current value is visible only here.
   */
  onOpenChange?: (open: boolean) => void;
  /** Shown while value is "" (e.g. after a reset, or a legacy category to re-pick). */
  placeholder?: string;
  /** Categories to leave out of the list. */
  exclude?: readonly string[];
  invalid?: boolean;
  triggerRef?: Ref<HTMLButtonElement>;
  "aria-describedby"?: string;
};

// No `required`: Radix's hidden native <select> would block submit with a
// browser bubble on an unfocusable control; callers validate in JS instead.
export const CategorySelect = ({
  type,
  id,
  value,
  onChange,
  onOpenChange,
  placeholder = CATEGORY_PLACEHOLDER,
  exclude = [],
  invalid,
  triggerRef,
  "aria-describedby": describedBy,
}: Props) => (
  <Select value={value} onValueChange={onChange} onOpenChange={onOpenChange}>
    <SelectTrigger
      ref={triggerRef}
      id={id}
      className="w-full"
      aria-label={id ? undefined : "Category"}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
    >
      <SelectValue placeholder={placeholder} />
    </SelectTrigger>
    <SelectContent>
      {categoriesFor(type)
        .filter((category) => !exclude.includes(category))
        .map((category) => (
          <SelectItem key={category} value={category}>
            {category}
          </SelectItem>
        ))}
    </SelectContent>
  </Select>
);
