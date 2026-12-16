// Canonical Swiss-Geometric Minerva Owl Mark & Wordmark (matches Slot 3 Option B).

export function MinervaOwlMark({ size = 28, className = "" }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path d="M12 12 L22 20 L16 32 C12 24 11 17 12 12Z" fill="#0A369D" />
      <path d="M52 12 L42 20 L48 32 C52 24 53 17 52 12Z" fill="#0A369D" />
      <path d="M17 20 A16 14 0 0 1 47 20 L47 34 L17 34 Z" fill="#00A3FF" />
      <rect x="16" y="18" width="32" height="16" rx="8" fill="#0A369D" />
      <path d="M16 32 C16 46 24 55 36 55 C44 55 48 48 48 34 L16 32 Z" fill="#00A3FF" />
      <path d="M16 32 C16 44 22 52 30 54 C24 48 22 41 24 32 Z" fill="#0A369D" />
      <path d="M46 37 C54 35 58 28 56 20 C51 25 46 30 43 35 Z" fill="#0A369D" />
      <path d="M45 35 C51 33 54 28 53 23 C49 27 46 31 44 34 Z" fill="#FF6B4A" />
      <circle cx="25" cy="26" r="6" fill="#FFFFFF" />
      <circle cx="39" cy="26" r="6" fill="#FFFFFF" />
      <circle cx="25" cy="26" r="2.7" fill="#0A369D" />
      <circle cx="39" cy="26" r="2.7" fill="#FF6B4A" />
      <polygon points="32,27 29.2,31.5 32,35.5 34.8,31.5" fill="#FFD147" />
      <circle cx="29" cy="43" r="6.5" fill="#0A369D" />
      <path d="M29 38.5 L30.4 41.6 L33.5 43 L30.4 44.4 L29 47.5 L27.6 44.4 L24.5 43 L27.6 41.6 Z" fill="#FF6B4A" />
      <path d="M51 11 L52 13.5 L54.5 14.5 L52 15.5 L51 18 L50 15.5 L47.5 14.5 L50 13.5 Z" fill="#FFD147" />
    </svg>
  );
}

export function MinervaSpark({ size = 12, className = "" }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M8 0.5 L9.8 6.2 L15.5 8 L9.8 9.8 L8 15.5 L6.2 9.8 L0.5 8 L6.2 6.2 Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function MinervaMonogramMark({ size = 84, className = "" }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <rect width="64" height="64" rx="16" fill="#0A2540" />
      <rect x="0.75" y="0.75" width="62.5" height="62.5" rx="15.25" stroke="#1E3A5F" strokeWidth="1.5" />
      <path
        d="M11 49 V23 H18.5 L26.5 36.5 L34.5 23 H42 V49 H35 V33.5 L26.5 46.5 L18 33.5 V49 Z"
        fill="#FFFFFF"
      />
      <path
        d="M49 10 L51.1 15.9 L57 18 L51.1 20.1 L49 26 L46.9 20.1 L41 18 L46.9 15.9 Z"
        fill="#00A3FF"
      />
    </svg>
  );
}

export function MinervaWordmark({ showMark = true, size = "md" }) {
  const markSize = size === "sm" ? 24 : 28;
  return (
    <span className={`minerva-wordmark minerva-wordmark-${size}`}>
      {showMark && (
        <span className="minerva-mark-frame">
          <MinervaOwlMark size={markSize} />
        </span>
      )}
      <span className="minerva-wordmark-label">
        Minerva
        <MinervaSpark size={11} className="minerva-wordmark-spark" />
      </span>
    </span>
  );
}
