interface AppLogoProps {
  className?: string;
}

/**
 * Graph A, the app's mark: the drawing of the app icon and favicon (brand kit, "Logo refined"), in `color`.
 * The legs stop on the feet's ring instead of at its centre, so the feet stay hollow on any background.
 */
export function AppLogo({ className }: AppLogoProps) {
  return (
    <svg className={className} viewBox="0 0 96 96" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" aria-hidden="true">
      <line x1="48" y1="24" x2="30.31" y2="66.46" />
      <line x1="48" y1="24" x2="65.69" y2="66.46" />
      <line x1="37" y1="51" x2="59" y2="51" />
      <circle cx="48" cy="24" r="6.5" fill="currentColor" stroke="none" />
      <circle cx="28" cy="72" r="6" />
      <circle cx="68" cy="72" r="6" />
    </svg>
  );
}
