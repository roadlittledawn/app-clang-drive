import { OpenRedaction } from "@openredaction/core";

/**
 * Masks sensitive numbers in text read from files, before it's stored for search or sent to AI
 * (R57). A backstop for files outside a "Don't read contents" folder: it only sees text, so scans
 * and photos still go to AI as images (the setting is what keeps those private).
 *
 * Two passes: our own REDACTIONS first, then the openredaction library for what they don't
 * cover, limited to LIBRARY_TYPES (its dates, names, usernames and phone numbers would mask
 * things people search for). To catch something new, add an entry to REDACTIONS, or a type to
 * LIBRARY_TYPES, and a case to redact.test.ts.
 */

export interface Redaction {
  /** Short name, for logs and tests. */
  name: string;
  /** Must have the g flag. Group 1, when there is one, is the part masked (the rest is a label to keep). */
  pattern: RegExp;
  /** Extra check on the masked part (a checksum), so look-alike numbers are left alone. */
  valid?: (value: string) => boolean;
}

const digits = (s: string) => s.replace(/\D/g, "");

/** Luhn checksum: what every card number passes. */
export function luhn(value: string): boolean {
  const d = digits(value);
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2 === 1) n = n * 2 > 9 ? n * 2 - 9 : n * 2;
    sum += n;
  }
  return sum % 10 === 0;
}

/** Social Security numbers that can't be issued (000, 666 or 9xx area; 00 group; 0000 serial). */
const realSsn = (value: string) => {
  const d = digits(value);
  return !/^(000|666|9)/.test(d) && d.slice(3, 5) !== "00" && d.slice(5) !== "0000";
};

/** A label such as "Account number:", then the value. */
const labelled = (label: string, value: string) => new RegExp(`\\b(?:${label})\\b[\\s.:#-]*(?:is\\s+)?(${value})`, "gi");

export const REDACTIONS: Redaction[] = [
  // 123-45-6789 or 123 45 6789 (SSN, or an ITIN, which is 9xx and kept by this pattern too).
  { name: "ssn", pattern: /(?<![\d-])(\d{3}[- ]\d{2}[- ]\d{4})(?![\d-])/g, valid: (v) => realSsn(v) || /^9\d{2}[- ]?[5-9]\d/.test(v) },
  // 123456789 next to a label that says what it is.
  { name: "ssn-labelled", pattern: labelled("SSN|SSA|social\\s+security(?:\\s+(?:no|number|#))?|ITIN|TIN|taxpayer\\s+id(?:entification)?(?:\\s+number)?", "\\d{9}"), valid: realSsn },
  // Card numbers: 13 to 19 digits, in groups or not, that pass the Luhn check.
  { name: "card", pattern: /(?<!\d)(\d(?:[ -]?\d){12,18})(?!\d)/g, valid: luhn },
  // Bank and other account numbers, only when labelled: the digits alone look like anything.
  { name: "account", pattern: labelled("(?:bank\\s+|checking\\s+|savings\\s+)?acc(?:oun)?t\\.?(?:\\s+(?:no|number|#))?|acct", "\\d[\\d -]{4,20}\\d(?![A-Z])|[A-Z0-9]{1,6}-\\d{4,17}") },
  // Passport and driver's licence numbers, when labelled (formats differ by country and state).
  { name: "id-number", pattern: labelled("passport(?:\\s+(?:no|number|#))?|driver'?s?\\s+licen[cs]e(?:\\s+(?:no|number|#))?|DL\\s*(?:no|#)", "[A-Z0-9]{5,15}") },
  // Medicare Beneficiary Identifier: 1EG4-TE5-MK73.
  { name: "medicare", pattern: /\b([1-9][AC-HJKMNP-RT-Y][AC-HJKMNP-RT-Y\d]\d-?[AC-HJKMNP-RT-Y][AC-HJKMNP-RT-Y\d]\d-?[AC-HJKMNP-RT-Y]{2}\d{2})\b/g },
  // Passwords and PINs written down: "Password: hunter2".
  { name: "password", pattern: labelled("password|passcode|passwd|PIN", "(?!\\[hidden\\])\\S{3,64}") },
  // Keys and secrets someone may have saved in a file.
  { name: "private-key", pattern: /(-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----)/g },
  { name: "api-key", pattern: /\b((?:sk-ant-[\w-]{20,}|sk-[A-Za-z0-9]{32,}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{36,}|ca_key_[\w-]{16,}))\b/g },
];

/** Keeps the last four letters or digits of numbers people recognize by them, and masks the rest. */
function mask(value: string, name: string): string {
  if (name === "private-key" || name === "api-key" || name === "password") return "[hidden]";
  const keep = 4;
  let seen = 0;
  const total = value.replace(/[^A-Za-z0-9]/g, "").length;
  return value.replace(/[A-Za-z0-9]/g, (c) => (++seen > total - keep ? c : "•"));
}

/** The text with every match masked, and how many of each were masked. */
export function redact(text: string, rules: Redaction[] = REDACTIONS): { text: string; counts: Record<string, number> } {
  const counts: Record<string, number> = {};
  let out = text;
  for (const rule of rules) {
    out = out.replace(rule.pattern, (match: string, ...rest: unknown[]) => {
      const group = typeof rest[0] === "string" ? rest[0] : undefined;
      const value = group ?? match;
      if (rule.valid && !rule.valid(value)) return match;
      counts[rule.name] = (counts[rule.name] ?? 0) + 1;
      const at = group ? match.lastIndexOf(group) : 0;
      return match.slice(0, at) + mask(value, rule.name) + match.slice(at + value.length);
    });
  }
  return { text: out, counts };
}

/** The library's types we use: IDs, accounts, cards, health numbers, keys and tokens (not dates, names or handles). */
export const LIBRARY_TYPES = [
  "SSN", "ITIN", "TAX_ID", "CREDIT_CARD", "IBAN", "CARD_TRACK1_DATA", "CARD_TRACK2_DATA", "PAYMENT_TOKEN",
  "INVESTMENT_ACCOUNT", "TRADING_ACCOUNT", "LOAN_ACCOUNT", "RETIREMENT_ACCOUNT",
  "PASSPORT_US", "PASSPORT_MRZ_TD1", "PASSPORT_MRZ_TD3", "DRIVING_LICENSE_US", "BORDER_CROSSING_CARD",
  "MEDICAL_RECORD_NUMBER", "HEALTH_INSURANCE_CLAIM", "HEALTH_PLAN_NUMBER",
  "BITCOIN_ADDRESS", "ETHEREUM_ADDRESS",
  "AWS_ACCESS_KEY", "AWS_SECRET_KEY", "OPENAI_API_KEY", "GOOGLE_API_KEY", "STRIPE_API_KEY", "GITHUB_TOKEN", "SLACK_TOKEN",
  "NPM_TOKEN", "JWT_TOKEN", "BEARER_TOKEN", "OAUTH_CLIENT_SECRET", "PRIVATE_KEY", "SSH_PRIVATE_KEY",
];
/** Library types hidden whole; the rest keep their last four characters. */
const SECRET_TYPE = /KEY|TOKEN|SECRET|TRACK/;

let library: OpenRedaction | undefined;
const shield = () =>
  (library ??= new OpenRedaction({ patterns: LIBRARY_TYPES, includeNames: false, includeAddresses: false, includePhones: false, includeEmails: false }));

/** Our patterns, then the library's for what's left. Masks in our style either way. */
export async function redactAll(text: string): Promise<{ text: string; counts: Record<string, number> }> {
  const ours = redact(text);
  if (!ours.text) return ours;
  const { detections } = await shield().detect(ours.text);
  const counts = { ...ours.counts };
  let out = ours.text;
  // Last first, so earlier positions stay right; skip what's already masked and overlaps.
  let end = Infinity;
  for (const d of [...detections].sort((a, b) => b.position[0] - a.position[0])) {
    const [from, to] = d.position;
    const value = out.slice(from, to);
    // A match with no digit is a word the library mistook (it once took "number" for an account).
    if (to > end || value !== d.value || !/\d/.test(value) || value.includes("•") || value.includes("[hidden]")) continue;
    const name = `lib:${d.type}`;
    counts[name] = (counts[name] ?? 0) + 1;
    out = out.slice(0, from) + (SECRET_TYPE.test(d.type) ? "[hidden]" : mask(value, name)) + out.slice(to);
    end = from;
  }
  return { text: out, counts };
}

/** Just the masked text, both passes. */
export const redactText = async (text: string) => (await redactAll(text)).text;
