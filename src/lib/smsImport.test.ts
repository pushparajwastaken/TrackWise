// Every sample is synthetic, as in smsParser.test.ts.
import { describe, expect, it } from "vitest";
import { splitSms } from "./smsImport";

const A = "Rs 100.00 debited from A/c XX1234 on 03-12-26 to VPA shop@ybl";
const B = "Rs 200.00 credited to A/c XX1234 on 04-12-26 from ACME";

describe("splitSms", () => {
  it("separates messages at blank lines, however many", () => {
    expect(splitSms(`\n${A}\r\n \r\n\r\n${B}\n\n`)).toEqual([A, B]);
  });

  it("keeps one message that is printed over several lines together", () => {
    const sms = "Sent Rs.250.00\nFrom HDFC Bank A/C *1234\nTo CHAI POINT\nOn 08/12/26\nRef 634512345678";
    expect(splitSms(sms)).toEqual([sms]);
  });

  it("separates lines that are each a transaction of their own", () => {
    expect(splitSms(`${A}\n${B}`)).toEqual([A, B]);
  });

  it("returns nothing for blank text", () => {
    expect(splitSms(" \n\n ")).toEqual([]);
  });
});
