import type { Lang } from './languages';

/**
 * Vector SVG flag icons for the extensible Audio ToolZ language selector.
 * Rendered as crisp inline SVGs so Windows / WebView2 displays full-color flags
 * (Windows does not render Unicode regional indicator flag emojis in color).
 */
export function LanguageFlag({ code, className = 'lang-flag-svg' }: { code: Lang; className?: string }) {
  const clipId = `flag-clip-${code}`;
  return (
    <svg
      className={className}
      viewBox="0 0 28 20"
      width="28"
      height="20"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <clipPath id={clipId}>
          <rect x="0.5" y="0.5" width="27" height="19" rx="2.5" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        {code === 'fr' && (
          <>
            <rect x="0" y="0" width="9.34" height="20" fill="#0055A4" />
            <rect x="9.33" y="0" width="9.34" height="20" fill="#FFFFFF" />
            <rect x="18.66" y="0" width="9.34" height="20" fill="#EF4135" />
          </>
        )}
        {code === 'en' && (
          <>
            <rect x="0" y="0" width="28" height="20" fill="#012169" />
            <path d="M0 0 L28 20 M28 0 L0 20" stroke="#FFFFFF" strokeWidth="4.2" />
            <path d="M0 0 L28 20 M28 0 L0 20" stroke="#C8102E" strokeWidth="1.9" />
            <path d="M14 0 V20 M0 10 H28" stroke="#FFFFFF" strokeWidth="6" />
            <path d="M14 0 V20 M0 10 H28" stroke="#C8102E" strokeWidth="3.4" />
          </>
        )}
        {code === 'es' && (
          <>
            <rect x="0" y="0" width="28" height="5" fill="#AA151B" />
            <rect x="0" y="5" width="28" height="10" fill="#F1BF00" />
            <rect x="0" y="15" width="28" height="5" fill="#AA151B" />
            <rect x="6.5" y="7.4" width="3.6" height="5.2" rx="1" fill="#AA151B" />
            <rect x="7.3" y="8.2" width="2" height="3.2" fill="#F1BF00" />
          </>
        )}
        {code === 'de' && (
          <>
            <rect x="0" y="0" width="28" height="6.67" fill="#111111" />
            <rect x="0" y="6.67" width="28" height="6.67" fill="#DD0000" />
            <rect x="0" y="13.33" width="28" height="6.67" fill="#FFCE00" />
          </>
        )}
        {code === 'it' && (
          <>
            <rect x="0" y="0" width="9.34" height="20" fill="#009246" />
            <rect x="9.33" y="0" width="9.34" height="20" fill="#FFFFFF" />
            <rect x="18.66" y="0" width="9.34" height="20" fill="#CE2B37" />
          </>
        )}
        {code === 'pt' && (
          <>
            <rect x="0" y="0" width="11.2" height="20" fill="#006600" />
            <rect x="11.2" y="0" width="16.8" height="20" fill="#FF0000" />
            <circle cx="11.2" cy="10" r="4.1" fill="#FFCC00" />
            <rect x="9.5" y="7.9" width="3.4" height="4.2" rx="1" fill="#FF0000" />
            <rect x="10.2" y="8.6" width="2" height="2.6" rx="0.5" fill="#FFFFFF" />
          </>
        )}
        {code === 'nl' && (
          <>
            <rect x="0" y="0" width="28" height="6.67" fill="#AE1C28" />
            <rect x="0" y="6.67" width="28" height="6.67" fill="#FFFFFF" />
            <rect x="0" y="13.33" width="28" height="6.67" fill="#21468B" />
          </>
        )}
        {code === 'ja' && (
          <>
            <rect x="0" y="0" width="28" height="20" fill="#FFFFFF" />
            <circle cx="14" cy="10" r="5.4" fill="#BC002D" />
          </>
        )}
        {code === 'zh' && (
          <>
            <rect x="0" y="0" width="28" height="20" fill="#DE2910" />
            <polygon
              points="5.6,3.4 6.5,6.1 9.3,6.1 7.0,7.7 7.9,10.4 5.6,8.8 3.3,10.4 4.2,7.7 1.9,6.1 4.7,6.1"
              fill="#FFDE00"
            />
            <circle cx="11.2" cy="3.6" r="0.9" fill="#FFDE00" />
            <circle cx="12.9" cy="5.7" r="0.9" fill="#FFDE00" />
            <circle cx="12.9" cy="8.4" r="0.9" fill="#FFDE00" />
            <circle cx="11.2" cy="10.4" r="0.9" fill="#FFDE00" />
          </>
        )}
        {code === 'ko' && (
          <>
            <rect x="0" y="0" width="28" height="20" fill="#FFFFFF" />
            <g transform="translate(14 10)">
              <path d="M-4.6 0 A4.6 4.6 0 0 1 4.6 0 A2.3 2.3 0 0 1 0 0 A2.3 2.3 0 0 0 -4.6 0 Z" fill="#CD2E3A" />
              <path d="M4.6 0 A4.6 4.6 0 0 1 -4.6 0 A2.3 2.3 0 0 1 0 0 A2.3 2.3 0 0 0 4.6 0 Z" fill="#0047A0" />
            </g>
            <g stroke="#111111" strokeWidth="1.05" strokeLinecap="butt">
              <path d="M4.3 5.7 L7.2 3.4 M5.3 6.9 L8.2 4.6 M6.3 8.1 L9.2 5.8" />
              <path d="M23.7 5.7 L20.8 3.4 M22.7 6.9 L19.8 4.6 M21.7 8.1 L18.8 5.8" />
              <path d="M4.3 14.3 L7.2 16.6 M5.3 13.1 L8.2 15.4 M6.3 11.9 L9.2 14.2" />
              <path d="M23.7 14.3 L20.8 16.6 M22.7 13.1 L19.8 15.4 M21.7 11.9 L18.8 14.2" />
            </g>
          </>
        )}
      </g>
      <rect
        x="0.5"
        y="0.5"
        width="27"
        height="19"
        rx="2.5"
        fill="none"
        stroke="rgba(255,255,255,0.28)"
        strokeWidth="0.9"
      />
    </svg>
  );
}
