import { parseBankSms } from "./smsParser";

/** Most messages accepted in one paste. */
export const MAX_SMS_MESSAGES = 50;

/**
 * Splits pasted text into messages. Blank lines separate them. Lines without a
 * blank line between them stay together, because many banks print one message
 * over several lines, unless at least two of the lines are transactions themselves.
 */
export function splitSms(text: string): string[] {
  return text
    .split(/\n[^\S\n]*\n\s*/)
    .flatMap((block) => {
      const lines = block.split("\n");
      return lines.filter((line) => parseBankSms(line).ok).length > 1 ? lines : [block];
    })
    .map((message) => message.trim())
    .filter((message) => message !== "");
}
