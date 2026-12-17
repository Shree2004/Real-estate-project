/** A standing person, the sign for "step inside". */
export function Person({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden>
      <circle cx="8" cy="3" r="2.1" fill="currentColor" />
      <path d="M5.2 6.2h5.6c.6 0 1 .4 1 1v3.3c0 .4-.3.7-.7.7h-.6l-.4 3.6c0 .4-.4.7-.8.7H6.7c-.4 0-.8-.3-.8-.7l-.4-3.6h-.6c-.4 0-.7-.3-.7-.7V7.2c0-.6.4-1 1-1Z" fill="currentColor" />
    </svg>
  );
}
