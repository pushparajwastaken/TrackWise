import { z } from "zod";
import { BILL_FREQUENCIES } from "@/lib/billSchedule";

export const recurringBillSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  category: z.string().trim().max(50).optional(),
  amount: z
    .number()
    .positive("Amount must be greater than 0")
    .max(1000000, "Amount is too large")
    .multipleOf(0.01, "Amount can have at most 2 decimal places"),
  frequency: z.enum(BILL_FREQUENCIES),
  startDate: z.iso.date("Start date must be a valid YYYY-MM-DD date"),
});

export type RecurringBillInput = z.infer<typeof recurringBillSchema>;
