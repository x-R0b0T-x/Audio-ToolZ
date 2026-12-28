import React from 'react';
import { useThemePalette } from '../utils/themePalette';
import { useThemedZonyxSrc } from '../utils/themedZonyx';
import logoImage from '../medias/logo.webp?url';
interface BrandLogoProps { size?: number; showWordmark?: boolean; wordmarkClassName?: string; spin?: boolean; }
export const BrandLogo: React.FC<BrandLogoProps> = ({ size = 28, showWordmark = true, wordmarkClassName = 'text-base', spin = false }) => {
  const palette = useThemePalette();
  const logoSrc = useThemedZonyxSrc('logo', logoImage);
  const isDefault = palette.id === 'default';
  return (
    <span className="inline-flex items-center gap-2 shrink-0 select-none">
      <img src={logoSrc} alt="" aria-hidden="true" width={size} height={size} draggable={false} className={`shrink-0 zonyx-brand-logo${spin ? ' zonyx-brand-logo-spin zonyx-welcome-vinyl' : ''}`} />
      {showWordmark && <span className={`font-display font-bold tracking-tight whitespace-nowrap ${wordmarkClassName}`}>
        <span data-zonyx-brand="audio" style={{ color: isDefault ? '#f8f8f2' : palette.textPrimary }}>Audio </span><span data-zonyx-brand="tool" style={{ color: isDefault ? '#39ff14' : palette.primary }}>Tool</span><span data-zonyx-brand="z" style={{ color: isDefault ? '#b34dff' : palette.secondary }}>Z</span>
      </span>}
    </span>
  );
};
