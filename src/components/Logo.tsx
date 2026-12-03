/** Ikon AsesmenKu: lembar jawaban dengan tanda centang. Sama dengan public/logo.svg dan app/icon.svg. */
export function BrandIcon({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="ak-bg" x1="6" y1="0" x2="58" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#6366f1" />
          <stop offset="1" stopColor="#0d9488" />
        </linearGradient>
        <linearGradient id="ak-sheet" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#eef2ff" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#ak-bg)" />
      <path d="M19 10h19l11 11v27a4 4 0 0 1-4 4H19a4 4 0 0 1-4-4V14a4 4 0 0 1 4-4z" fill="url(#ak-sheet)" />
      <path d="M38 10v7a4 4 0 0 0 4 4h7z" fill="#c7d2fe" />
      <rect x="21" y="26" width="17" height="3.2" rx="1.6" fill="#818cf8" />
      <rect x="21" y="33" width="23" height="3.2" rx="1.6" fill="#c7d2fe" />
      <rect x="21" y="40" width="13" height="3.2" rx="1.6" fill="#c7d2fe" />
      <circle cx="45" cy="45" r="12" fill="#f59e0b" stroke="#ffffff" strokeWidth="3" />
      <path d="M39.2 45.6l4.2 4.2 7.6-8.6" fill="none" stroke="#ffffff" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Brand({ size = 36 }: { size?: number }) {
  return (
    <span className="brand" aria-label="AsesmenKu">
      <BrandIcon size={size} />
      <span className="brand-name">
        Asesmen<strong>Ku</strong>
      </span>
    </span>
  );
}
