/**
 * The "Clang Drive" wordmark: Monoton, with '80s neon colors traveling across the letters (the
 * `.wordmark` rule in globals.css). It's real text, so its accessible name is "Clang Drive".
 * Monoton reads only large: keep it at 24px or more, and use it for nothing else.
 */
export function Wordmark({ className = "" }: { className?: string }) {
  return <span className={`wordmark ${className}`}>Clang Drive</span>;
}
