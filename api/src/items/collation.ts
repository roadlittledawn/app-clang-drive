import type { CollationOptions } from "mongodb";

/**
 * How names compare everywhere: case-insensitive ("Photos" = "photos"), accent-sensitive, and
 * number-aware ("Scan 2" < "Scan 10"). The unique-name index and listings must use the same one.
 */
export const NAME_COLLATION: CollationOptions = { locale: "en", strength: 2, numericOrdering: true };
