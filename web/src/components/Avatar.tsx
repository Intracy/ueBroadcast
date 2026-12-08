import { useState } from 'react';

/** Rundes Profilbild eines Runners; verschwindet, wenn das Bild nicht lädt. */
export function Avatar({ src, className = '' }: { src: string | null | undefined; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!src || failed === src) return null;
  return (
    <img
      className={`avatar ${className}`}
      src={src}
      alt=""
      aria-hidden
      draggable={false}
      decoding="async"
      onError={() => setFailed(src)}
    />
  );
}
