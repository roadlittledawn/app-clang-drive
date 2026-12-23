import { describe, expect, it } from "vitest";
import { luhn, redact } from "./redact.js";

// Each case: the text in, the text out. Add one here with every new pattern.
const cases: [string, string, string][] = [
  ["ssn", "SSN 123-45-6789 on file", "SSN •••-••-6789 on file"],
  ["ssn spaced", "Spouse: 234 56 7890.", "Spouse: ••• •• 7890."],
  ["itin", "ITIN 912-70-1234", "ITIN •••-••-1234"],
  ["ssn labelled, no dashes", "Social security number: 123456789", "Social security number: •••••6789"],
  ["card", "Visa 4111 1111 1111 1111 exp 04/29", "Visa •••• •••• •••• 1111 exp 04/29"],
  ["account", "Checking account number: 0012345678", "Checking account number: ••••••5678"],
  ["acct #", "Acct # 987-654-3210", "Acct # •••-•••-3210"],
  ["passport", "Passport No. X12345678", "Passport No. •••••5678"],
  ["driver's license", "Driver's License: D1234567", "Driver's License: ••••4567"],
  ["medicare", "Medicare 1EG4-TE5-MK73", "Medicare ••••-•••-MK73"],
  ["password", "wifi password: hunter2!", "wifi password: [hidden]"],
  ["api key", "key AKIAABCDEFGHIJKLMNOP here", "key [hidden] here"],
];

const untouched: [string, string][] = [
  ["phone", "Call 503-555-0123"],
  ["date", "Filed 2019-04-15"],
  ["impossible ssn", "Case 000-12-3456 and 123-00-4567"],
  ["long number failing luhn", "Order 4111 1111 1111 1112"],
  ["unlabelled 9 digits", "Invoice 123456789"],
  ["zip+4", "Portland OR 97201-1234"],
  ["money", "Refund $1,234.56 of 12,345"],
];

describe("redact (R57)", () => {
  it.each(cases)("masks %s", (_name, input, output) => {
    expect(redact(input).text).toBe(output);
  });

  it.each(untouched)("leaves a %s alone", (_name, input) => {
    expect(redact(input).text).toBe(input);
  });

  it("counts what it masked", () => {
    expect(redact("123-45-6789 and 234-56-7890, card 4111111111111111").counts).toEqual({ ssn: 2, card: 1 });
  });

  it("masks a private key block whole", () => {
    expect(redact("a\n-----BEGIN RSA PRIVATE KEY-----\nMIIabc\n-----END RSA PRIVATE KEY-----\nb").text).toBe("a\n[hidden]\nb");
  });

  it("checks card numbers with Luhn", () => {
    expect(luhn("4111111111111111")).toBe(true);
    expect(luhn("4111111111111112")).toBe(false);
  });
});
