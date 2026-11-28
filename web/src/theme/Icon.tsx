import { ICON_PATHS, type IconName } from './icons';

/** Material Symbol (Rounded). `filled` für aktive Zustände (z. B. gewähltes Ziel in der Navigation). */
export function Icon({
  name,
  filled = false,
  size = 24,
  className,
}: {
  name: IconName;
  filled?: boolean;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      className={`icon ${className ?? ''}`}
      viewBox="0 -960 960 960"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
    >
      <path d={ICON_PATHS[name][filled ? 1 : 0]} />
    </svg>
  );
}

export type { IconName };
