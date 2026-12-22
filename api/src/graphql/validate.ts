import { gqlError } from "./errors.js";

const CONTROL = /[\u0000-\u001f\u007f]/;

/** Trims a user-entered name and checks its length and characters. */
export function cleanName(raw: string, what: string, max = 100): string {
  const name = raw.normalize("NFC").trim();
  if (!name) throw gqlError("BAD_USER_INPUT", `${what} can't be empty.`);
  if (name.length > max) throw gqlError("BAD_USER_INPUT", `${what} can be at most ${max} characters.`);
  if (CONTROL.test(name)) throw gqlError("BAD_USER_INPUT", `${what} can't contain control characters.`);
  return name;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function cleanEmail(raw: string): string {
  const email = raw.trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 254) throw gqlError("BAD_USER_INPUT", "That doesn't look like an email address.");
  return email;
}

/** A file or folder name: a plain name, not a path. */
export function cleanItemName(raw: string, what: string): string {
  const name = cleanName(raw, what, 255);
  if (/[/\\]/.test(name)) throw gqlError("BAD_USER_INPUT", `${what} can't contain / or \\.`);
  if (name === "." || name === "..") throw gqlError("BAD_USER_INPUT", `${what} can't be . or ..`);
  return name;
}
