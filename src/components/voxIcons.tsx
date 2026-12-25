import React from 'react';

export type VoxGlyphCol = 'dyn' | 'tone' | 'space' | 'sfx';

interface VoxModeGlyphProps {
  col: VoxGlyphCol;
  modeId: string;
}

/** Couleurs de référence Z-Stéréo par colonne : Rose, Orange, Vert, Bleu. */
export const VOX_COL_ACCENTS: Record<VoxGlyphCol, { main: string; soft: string; white: string }> = {
  dyn: { main: '#ff2e93', soft: '#ff8ec7', white: '#fff0f7' },
  tone: { main: '#ff9900', soft: '#ffc76b', white: '#fff6e8' },
  space: { main: '#39ff14', soft: '#9dff88', white: '#f0ffec' },
  sfx: { main: '#00d4ff', soft: '#7de8ff', white: '#edfaff' },
};

/**
 * 41 icônes néon vectorielles fidèles aux captures Xvox Pro,
 * colorisées selon les 4 colonnes Audio ToolZ (Dynamics Rose, Tone Orange, Space Vert, SFX Bleu).
 */
export function VoxModeGlyph({ col, modeId }: VoxModeGlyphProps): React.ReactElement {
  const { main, soft, white } = VOX_COL_ACCENTS[col];

  const base = {
    viewBox: '0 0 80 56',
    width: 72,
    height: 50,
    fill: 'none',
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    style: { filter: `drop-shadow(0 0 6px ${main}99) drop-shadow(0 0 14px ${main}44)` },
  };

  if (col === 'dyn') {
    switch (modeId) {
      case 'opto-fet':
        return (
          <svg {...base} stroke={main} strokeWidth="2">
            <path d="M40 7 C29 7 24 15 24 22 C24 29 30 33 32 39 H48 C50 33 56 29 56 22 C56 15 51 7 40 7 Z" />
            <path d="M33 43 H47 M34 47 H46 M36 51 H44" stroke={white} strokeWidth="1.8" />
            <path d="M35 39 V27 C35 23 38 20 40 20 C42 20 45 23 45 27 V39" stroke={soft} strokeWidth="1.6" />
            <path d="M37 28 Q40 24 43 28" stroke={white} strokeWidth="1.4" />
          </svg>
        );
      case 'smooth':
        return (
          <svg {...base} stroke={main} strokeWidth="2">
            <path d="M12 28 Q16 20 20 28 T28 28 T36 28 T44 28 T52 28 T60 28 T68 28" stroke={white} strokeWidth="1.3" opacity="0.45" />
            <path d="M14 28 C16 23 18 23 20 28 C22 36 24 36 26 28 C29 14 31 14 34 28 C37 47 39 47 42 28 C45 10 47 10 50 28 C53 42 55 42 58 28 C60 19 62 19 64 28 C66 32 67 30 68 28" stroke={main} strokeWidth="2.2" />
            <path d="M26 28 C29 14 31 14 34 28 C37 47 39 47 42 28" stroke={soft} strokeWidth="1.9" />
          </svg>
        );
      case 'vca-fet':
        return (
          <svg {...base} stroke={main} strokeWidth="2">
            <polygon points="24,10 24,46 58,28" />
            <line x1="16" y1="20" x2="24" y2="20" />
            <line x1="16" y1="36" x2="24" y2="36" />
            <line x1="58" y1="28" x2="66" y2="28" />
            <line x1="20" y1="47" x2="53" y2="11" stroke={soft} strokeWidth="2" />
            <polyline points="47,11 53,11 53,17" stroke={white} strokeWidth="1.8" />
          </svg>
        );
      case 'mobius':
        return (
          <svg {...base} stroke={main} strokeWidth="2">
            <ellipse cx="40" cy="28" rx="22" ry="12" />
            <ellipse cx="40" cy="28" rx="15" ry="7.5" stroke={soft} strokeWidth="1.6" />
            <path d="M19 25 C25 14 55 14 61 25" stroke={white} strokeWidth="1.4" opacity="0.85" />
            <path d="M19 31 C25 42 55 42 61 31" stroke={main} strokeWidth="1.6" />
          </svg>
        );
      case 'vox-bus':
        return (
          <svg {...base} stroke={main} strokeWidth="2.2">
            <line x1="26" y1="8" x2="26" y2="48" />
            <line x1="40" y1="8" x2="40" y2="48" />
            <line x1="54" y1="8" x2="54" y2="48" />
            <rect x="21" y="18" width="10" height="5" rx="2" fill="#0b0813" stroke={soft} />
            <rect x="35" y="30" width="10" height="5" rx="2" fill="#0b0813" stroke={white} />
            <rect x="49" y="13" width="10" height="5" rx="2" fill="#0b0813" stroke={soft} />
          </svg>
        );
      case 'tube-fet':
        return (
          <svg {...base} stroke={main} strokeWidth="2">
            <path d="M31 38 V15 C31 9 35 6 40 6 C45 6 49 9 49 15 V38" />
            <path d="M34 15 H46 M34 22 H46 M34 29 H46" stroke={soft} strokeWidth="1.5" />
            <line x1="40" y1="12" x2="40" y2="33" stroke={white} strokeWidth="1.4" />
            <rect x="28" y="38" width="24" height="6" rx="2" />
            <line x1="33" y1="44" x2="33" y2="50" stroke={white} />
            <line x1="40" y1="44" x2="40" y2="50" stroke={white} />
            <line x1="47" y1="44" x2="47" y2="50" stroke={white} />
          </svg>
        );
      case 'fet':
      default:
        return (
          <svg {...base} stroke={main} strokeWidth="2">
            <circle cx="43" cy="28" r="18" />
            <line x1="16" y1="28" x2="36" y2="28" stroke={soft} strokeWidth="2.1" />
            <line x1="36" y1="18" x2="36" y2="38" stroke={white} strokeWidth="2.2" />
            <polyline points="42,20 49,20 49,10" />
            <polyline points="42,36 49,36 49,46" />
            <line x1="42" y1="28" x2="49" y2="28" />
            <polygon points="36,28 42,25 42,31" fill={soft} stroke="none" />
          </svg>
        );
    }
  }

  if (col === 'tone') {
    switch (modeId) {
      case 'modern':
        return (
          <svg {...base} stroke={main} strokeWidth="2.1">
            <line x1="10" y1="30" x2="70" y2="30" stroke={white} strokeWidth="1.2" opacity="0.45" />
            <path d="M12 30 C18 30 22 40 28 38 C34 36 38 26 44 20 C50 15 55 24 68 29" stroke={main} strokeWidth="2.3" />
            <circle cx="28" cy="38" r="3.4" fill={soft} stroke={white} strokeWidth="1.4" />
            <circle cx="46" cy="20" r="3.4" fill={main} stroke={white} strokeWidth="1.4" />
          </svg>
        );
      case 'clear':
        return (
          <svg {...base} stroke={main} strokeWidth="2">
            <g transform="rotate(22 40 28)">
              <rect x="31" y="10" width="18" height="32" rx="9" />
              <line x1="31" y1="20" x2="49" y2="20" stroke={soft} strokeWidth="1.5" />
              <line x1="31" y1="26" x2="49" y2="26" stroke={white} strokeWidth="1.2" opacity="0.8" />
              <line x1="31" y1="32" x2="49" y2="32" stroke={soft} strokeWidth="1.5" />
              <circle cx="40" cy="46" r="3.2" stroke={white} />
            </g>
          </svg>
        );
      case 'vintage':
        return (
          <svg {...base} stroke={main} strokeWidth="2">
            <circle cx="40" cy="28" r="18" stroke={soft} />
            <path d="M40 9 L46 14 L54 14 L56 22 L60 28 L56 34 L54 42 L46 42 L40 47 L34 42 L26 42 L24 34 L20 28 L24 22 L26 14 L34 14 Z" />
            <circle cx="40" cy="28" r="10" stroke={white} strokeWidth="1.3" opacity="0.6" />
            <line x1="40" y1="18" x2="47" y2="12" stroke={white} strokeWidth="2.4" />
          </svg>
        );
      case 'brit-clean':
        return (
          <svg {...base} stroke={main} strokeWidth="2">
            <circle cx="40" cy="28" r="19" stroke={soft} strokeDasharray="3 2.5" />
            <circle cx="40" cy="28" r="15" />
            <circle cx="40" cy="28" r="10" stroke={white} strokeWidth="1.4" opacity="0.7" />
            <line x1="40" y1="14" x2="40" y2="21" stroke={white} strokeWidth="2.4" />
          </svg>
        );
      case 'vintage-tube':
        return (
          <svg {...base} stroke={main} strokeWidth="2">
            <path d="M30 37 V14 C30 9 34 6 40 6 C46 6 50 9 50 14 V37" />
            <rect x="35" y="13" width="10" height="17" rx="3" stroke={soft} strokeWidth="1.6" />
            <line x1="40" y1="16" x2="40" y2="27" stroke={white} strokeWidth="1.6" />
            <rect x="28" y="37" width="24" height="6" rx="2" stroke={soft} />
            <path d="M33 43 V49 M38 43 V49 M42 43 V49 M47 43 V49" stroke={white} strokeWidth="1.6" />
          </svg>
        );
      case 'nyc':
        return (
          <svg {...base} stroke={main} strokeWidth="2">
            <circle cx="40" cy="28" r="16" />
            <circle cx="40" cy="28" r="11" stroke={soft} strokeWidth="1.6" />
            <rect x="44" y="8" width="5" height="7" rx="1.5" transform="rotate(24 46 11)" fill="#0b0813" stroke={main} />
            <rect x="24" y="40" width="5" height="7" rx="1.5" transform="rotate(24 26 43)" fill="#0b0813" stroke={main} />
            <line x1="40" y1="28" x2="46" y2="17" stroke={white} strokeWidth="2.1" />
          </svg>
        );
      case 'shaper':
      default:
        return (
          <svg {...base} stroke={main} strokeWidth="2">
            <g transform="rotate(26 40 28)">
              <rect x="34" y="7" width="12" height="42" rx="6" />
              <rect x="30" y="21" width="20" height="11" rx="3" fill="#0b0813" stroke={soft} strokeWidth="2" />
              <line x1="34" y1="26.5" x2="46" y2="26.5" stroke={white} strokeWidth="1.8" />
            </g>
          </svg>
        );
    }
  }

  if (col === 'space') {
    switch (modeId) {
      case 'dark-hall':
        return (
          <svg {...base} stroke={main} strokeWidth="1.7">
            <ellipse cx="40" cy="40" rx="22" ry="7" />
            <path d="M18 40 C18 16 28 10 40 10 C52 10 62 16 62 40" strokeWidth="2" />
            <ellipse cx="40" cy="27" rx="18.5" ry="5" opacity="0.82" />
            <ellipse cx="40" cy="18" rx="12" ry="3.2" stroke={soft} opacity="0.9" />
            <path d="M40 10 V47 M29 13 Q26 28 29 44 M51 13 Q54 28 51 44" stroke={white} opacity="0.6" />
          </svg>
        );
      case 'plate':
        return (
          <svg {...base} stroke={main} strokeWidth="2">
            <polygon points="18,14 48,8 56,42 26,48" stroke={soft} opacity="0.78" />
            <polygon points="24,12 54,6 62,40 32,46" stroke={main} strokeWidth="1.9" />
            <line x1="21" y1="13" x2="51" y2="7" stroke={white} strokeWidth="1.1" opacity="0.65" />
          </svg>
        );
      case 'large-room':
        return (
          <svg {...base} stroke={main} strokeWidth="1.8">
            <polygon points="22,18 44,10 58,18 58,38 36,46 22,38" />
            <polyline points="22,18 36,26 58,18" stroke={soft} />
            <line x1="36" y1="26" x2="36" y2="46" stroke={soft} />
            <polyline points="22,38 44,30 58,38" strokeDasharray="2.5 2.5" opacity="0.65" stroke={white} />
            <line x1="44" y1="10" x2="44" y2="30" strokeDasharray="2.5 2.5" opacity="0.65" stroke={white} />
          </svg>
        );
      case 'vibrant':
        return (
          <svg {...base} stroke={main} strokeWidth="1.9">
            <path d="M20 28 A20 20 0 1 1 40 48" />
            <path d="M25 28 A15 15 0 1 1 48 41" stroke={soft} />
            <path d="M30 28 A10 10 0 1 1 40 38" stroke={white} strokeWidth="1.6" />
            <path d="M35 28 A5 5 0 1 1 44 31" />
            <path d="M22 36 A20 20 0 0 0 34 47" opacity="0.7" />
          </svg>
        );
      case 'digital':
        return (
          <svg {...base} stroke={main} strokeWidth="2.4">
            <path d="M16 18 H26 L29 22 V34 L26 38 H16 V18 Z" />
            <line x1="36" y1="18" x2="36" y2="38" stroke={soft} />
            <path d="M55 18 H44 L42 22 V34 L44 38 H55 V28 H49" />
            <line x1="63" y1="18" x2="63" y2="38" stroke={white} />
          </svg>
        );
      case 'room':
        return (
          <svg {...base} stroke={main} strokeWidth="2">
            <polygon points="18,22 40,12 62,22 40,32" stroke={soft} />
            <polyline points="18,22 18,36 40,46 62,36 62,22" />
            <line x1="40" y1="32" x2="40" y2="46" stroke={white} strokeWidth="1.6" />
            <polyline points="18,36 40,26 62,36" opacity="0.45" />
          </svg>
        );
      case 'chamber':
        return (
          <svg {...base} stroke={main} strokeWidth="2">
            <ellipse cx="40" cy="18" rx="18" ry="6.5" stroke={soft} />
            <path d="M22 18 V38 A18 6.5 0 0 0 58 38 V18" />
            <ellipse cx="40" cy="38" rx="18" ry="6.5" opacity="0.55" stroke={white} strokeWidth="1.4" />
          </svg>
        );
      case 'short-plate':
        return (
          <svg {...base} stroke={main} strokeWidth="2">
            <line x1="22" y1="10" x2="22" y2="44" stroke={white} strokeWidth="1.8" />
            <line x1="22" y1="44" x2="60" y2="44" stroke={white} strokeWidth="1.8" />
            <path d="M22 12 C27 32 39 39 58 43 L22 44 Z" fill={`${main}22`} stroke={main} strokeWidth="2.1" />
          </svg>
        );
      case 'crystal':
        return (
          <svg {...base} stroke={main} strokeWidth="1.9">
            <polygon points="28,12 52,12 62,24 40,48 18,24" />
            <polyline points="18,24 62,24" stroke={soft} />
            <polyline points="28,12 33,24 40,48 47,24 52,12" opacity="0.85" />
            <polyline points="33,24 40,12 47,24" stroke={white} strokeWidth="1.3" opacity="0.8" />
          </svg>
        );
      case 'bright-hall':
        return (
          <svg {...base} stroke={main} strokeWidth="1.9">
            <circle cx="40" cy="28" r="2.6" fill={white} stroke="none" />
            <path d="M33 20 Q29 28 33 36 M47 20 Q51 28 47 36" stroke={white} />
            <path d="M26 15 Q20 28 26 41 M54 15 Q60 28 54 41" stroke={soft} />
            <path d="M19 10 Q11 28 19 46 M61 10 Q69 28 61 46" />
          </svg>
        );
      case 'infini':
        return (
          <svg {...base} stroke={main} strokeWidth="2">
            <circle cx="40" cy="28" r="14" />
            <path d="M14 34 C16 25 60 15 66 22 C69 27 56 36 42 40 C26 45 12 42 14 34 Z" stroke={soft} strokeWidth="2" />
            <path d="M31 21 A14 14 0 0 1 48 18" stroke={white} strokeWidth="1.4" opacity="0.7" />
          </svg>
        );
      case 'retro':
        return (
          <svg {...base} stroke={main} strokeWidth="2">
            <circle cx="40" cy="28" r="20" />
            <circle cx="40" cy="28" r="13.5" stroke={soft} />
            <circle cx="40" cy="28" r="7" stroke={white} />
          </svg>
        );
      case 'ambiance':
        return (
          <svg {...base} stroke={main} strokeWidth="2">
            <rect x="20" y="10" width="40" height="36" rx="9" />
            <rect x="26" y="16" width="28" height="24" rx="6" stroke={soft} />
            <rect x="32" y="22" width="16" height="12" rx="3.5" stroke={white} strokeWidth="1.5" />
          </svg>
        );
      case 'massive':
      default:
        return (
          <svg {...base} stroke={main} strokeWidth="1.8">
            <ellipse cx="40" cy="28" rx="22" ry="8.5" />
            <ellipse cx="40" cy="28" rx="22" ry="8.5" transform="rotate(60 40 28)" stroke={soft} />
            <ellipse cx="40" cy="28" rx="22" ry="8.5" transform="rotate(-60 40 28)" stroke={white} opacity="0.82" />
            <circle cx="40" cy="28" r="2.8" fill={main} stroke="none" />
          </svg>
        );
    }
  }

  // SFX (Bleu #00d4ff)
  switch (modeId) {
    case 'pitch-widener':
    case 'widen':
      return (
        <svg {...base} stroke={main} strokeWidth="2.1">
          <circle cx="32" cy="28" r="15" />
          <circle cx="48" cy="28" r="15" stroke={soft} />
          <path d="M40 15.6 A15 15 0 0 1 40 40.4 A15 15 0 0 1 40 15.6 Z" stroke={white} strokeWidth="1.3" opacity="0.7" />
        </svg>
      );
    case 'chorus':
      return (
        <svg {...base} stroke={main} strokeWidth="1.9">
          <circle cx="24" cy="21" r="5" stroke={soft} />
          <path d="M16 41 C16 33 32 33 32 41 Z" stroke={soft} />
          <circle cx="56" cy="21" r="5" stroke={soft} />
          <path d="M48 41 C48 33 64 33 64 41 Z" stroke={soft} />
          <circle cx="40" cy="18" r="6" stroke={white} />
          <path d="M30 43 C30 31 50 31 50 43 Z" fill="#090610" stroke={main} strokeWidth="2.1" />
        </svg>
      );
    case 'tape-sat':
    case 'sat':
      return (
        <svg {...base} stroke={main} strokeWidth="2">
          <rect x="14" y="13" width="52" height="30" rx="4" />
          <rect x="21" y="19" width="38" height="12" rx="2" stroke={soft} strokeWidth="1.6" />
          <circle cx="31" cy="25" r="3.4" stroke={white} />
          <circle cx="49" cy="25" r="3.4" stroke={white} />
          <line x1="34.4" y1="25" x2="45.6" y2="25" stroke={main} strokeWidth="1.4" />
          <polygon points="26,43 30,36 50,36 54,43" stroke={soft} strokeWidth="1.6" />
        </svg>
      );
    case 'mega-mod':
      return (
        <svg {...base} stroke={main} strokeWidth="2">
          <circle cx="40" cy="17" r="9.5" />
          <circle cx="40" cy="39" r="9.5" />
          <circle cx="29" cy="28" r="9.5" stroke={soft} />
          <circle cx="51" cy="28" r="9.5" stroke={soft} />
          <circle cx="40" cy="28" r="3" fill={white} stroke="none" opacity="0.7" />
        </svg>
      );
    case 'phaser':
      return (
        <svg {...base} stroke={main} strokeWidth="2.2">
          <line x1="12" y1="28" x2="68" y2="28" stroke={white} strokeWidth="1.2" opacity="0.45" />
          <path d="M12 28 C20 6 32 6 40 28 C48 50 60 50 68 28" />
          <path d="M16 28 C23 13 33 13 40 28 C47 43 57 43 64 28" stroke={soft} strokeWidth="1.4" opacity="0.8" />
        </svg>
      );
    case 'unison':
      return (
        <svg {...base} stroke={main} strokeWidth="2">
          <rect x="18" y="15" width="44" height="26" rx="13" />
          <rect x="24" y="20" width="32" height="16" rx="8" stroke={soft} strokeWidth="1.9" />
          <rect x="30" y="24" width="20" height="8" rx="4" stroke={white} strokeWidth="1.3" opacity="0.75" />
        </svg>
      );
    case 'amp':
      return (
        <svg {...base} stroke={main} strokeWidth="2">
          <rect x="16" y="10" width="48" height="36" rx="4" />
          <line x1="16" y1="21" x2="64" y2="21" stroke={soft} />
          <circle cx="25" cy="15.5" r="2" fill={white} stroke="none" />
          <circle cx="32" cy="15.5" r="2" fill={main} stroke="none" />
          <circle cx="39" cy="15.5" r="2" fill={white} stroke="none" />
          <rect x="22" y="26" width="36" height="15" rx="2" stroke={soft} strokeDasharray="3 3" />
          <rect x="32" y="6" width="16" height="4" rx="1.5" stroke={white} strokeWidth="1.4" />
        </svg>
      );
    case 'analog-xl':
      return (
        <svg {...base} stroke={main} strokeWidth="2">
          <path d="M18 32 A22 22 0 0 1 62 32" />
          <line x1="40" y1="32" x2="51" y2="14" stroke={white} strokeWidth="2.1" />
          <circle cx="40" cy="32" r="2.2" fill={soft} stroke="none" />
          <text x="40" y="48" textAnchor="middle" fill={soft} stroke="none" fontSize="14" fontWeight="900" fontStyle="italic" letterSpacing="1">XL</text>
        </svg>
      );
    case 'tube-xl':
      return (
        <svg {...base} stroke={main} strokeWidth="1.8">
          <rect x="18" y="25" width="44" height="6" rx="1.5" stroke={soft} />
          <path d="M23 25 V14 C23 11 29 11 29 14 V25 M36 25 V10 C36 7 44 7 44 10 V25 M51 25 V14 C51 11 57 11 57 14 V25" />
          <line x1="40" y1="13" x2="40" y2="23" stroke={white} strokeWidth="1.4" />
          <text x="40" y="48" textAnchor="middle" fill={soft} stroke="none" fontSize="14" fontWeight="900" fontStyle="italic" letterSpacing="1">XL</text>
        </svg>
      );
    case 'tape-xl':
      return (
        <svg {...base} stroke={main} strokeWidth="1.8">
          <circle cx="28" cy="20" r="9" stroke={soft} />
          <circle cx="52" cy="20" r="9" stroke={soft} />
          <circle cx="28" cy="20" r="2.5" fill={white} stroke="none" />
          <circle cx="52" cy="20" r="2.5" fill={white} stroke="none" />
          <path d="M19 20 L21 31 H59 L61 20" />
          <text x="40" y="48" textAnchor="middle" fill={soft} stroke="none" fontSize="14" fontWeight="900" fontStyle="italic" letterSpacing="1">XL</text>
        </svg>
      );
    case 'telephone':
      return (
        <svg {...base} stroke={main} strokeWidth="2.1">
          <path d="M24 14 L31 12 L34 21 L29 25 C32 31 37 35 43 37 L47 32 L56 35 L54 42 C41 44 21 31 24 14 Z" />
          <path d="M28 19 Q36 33 49 38" stroke={soft} strokeWidth="1.3" opacity="0.7" />
        </svg>
      );
    case 'radio':
      return (
        <svg {...base} stroke={main} strokeWidth="2">
          <rect x="14" y="16" width="52" height="30" rx="5" />
          <line x1="26" y1="16" x2="50" y2="7" stroke={white} strokeWidth="1.8" />
          <circle cx="29" cy="31" r="8.5" stroke={soft} />
          <line x1="43" y1="25" x2="58" y2="25" stroke={white} strokeWidth="1.6" />
          <line x1="43" y1="31" x2="58" y2="31" stroke={soft} strokeWidth="1.6" />
          <line x1="43" y1="37" x2="58" y2="37" stroke={white} strokeWidth="1.6" />
        </svg>
      );
    case 'mic':
    default:
      return (
        <svg {...base} stroke={main} strokeWidth="2">
          <rect x="30" y="7" width="20" height="27" rx="10" />
          <line x1="30" y1="16" x2="50" y2="16" stroke={soft} strokeWidth="1.4" />
          <line x1="30" y1="22" x2="50" y2="22" stroke={white} strokeWidth="1.2" opacity="0.7" />
          <path d="M24 25 A16 16 0 0 0 56 25" stroke={soft} />
          <line x1="40" y1="41" x2="40" y2="49" stroke={white} />
          <line x1="31" y1="49" x2="49" y2="49" stroke={main} />
        </svg>
      );
  }
}
