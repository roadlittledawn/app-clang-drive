import mercurius from "mercurius";

export type ErrorCode = "UNAUTHENTICATED" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT" | "BAD_USER_INPUT" | "RATE_LIMITED";

/** A GraphQL error with `extensions.code`, as the API contract specifies. */
export function gqlError(code: ErrorCode, message: string, extra: Record<string, unknown> = {}): Error {
  return new mercurius.ErrorWithProps(message, { code, ...extra });
}
