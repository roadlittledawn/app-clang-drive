import { describe, expect, it } from "vitest";
import { luhn, redact, redactAll } from "./redact.js";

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
  ["words after an account label", "Account number 12 Amount of Report on account. Report"],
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

  describe("with the library's second pass", () => {
    const libCases: [string, string, string][] = [
      ["health plan member ID", "Member ID W123456789", "Member ID ••••••6789"],
      ["JWT", "token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc123def456ghi789 end", "token [hidden] end"],
      // Ours runs first: the library alone masks "number" here and leaves the account.
      ["brokerage account", "Brokerage account number: 5WX-12345678", "Brokerage account number: •••-••••5678"],
    ];
    it.each(libCases)("masks %s", async (_name, input, output) => {
      expect((await redactAll(input)).text).toBe(output);
    });

    it.each([...untouched, ["dates", "Filed 9/12/2019 and 04/15/20"], ["short words", "user john99 and abcd1"]] as [string, string][])(
      "still leaves a %s alone",
      async (_name, input) => {
        expect((await redactAll(input)).text).toBe(input);
      },
    );

    it("changes nothing on a second run", async () => {
      const once = (await redactAll(cases.map((c) => c[1]).join("\n"))).text;
      expect(await redactAll(once)).toEqual({ text: once, counts: {} });
    });
  });
});
