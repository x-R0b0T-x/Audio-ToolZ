import React from 'react';
import logoImage from '../medias/logo.png?url';
interface BrandLogoProps { size?: number; showWordmark?: boolean; wordmarkClassName?: string; spin?: boolean; }
export const BrandLogo: React.FC<BrandLogoProps> = ({ size = 28, showWordmark = true, wordmarkClassName = 'text-base', spin = false }) => (
  <span className="inline-flex items-center gap-2 shrink-0 select-none">
    <img src={logoImage} alt="" aria-hidden="true" width={size} height={size} draggable={false} className={`shrink-0 zonyx-brand-logo${spin ? ' zonyx-brand-logo-spin zonyx-welcome-vinyl' : ''}`} />
    {showWordmark && <span className={`font-display font-bold tracking-tight whitespace-nowrap ${wordmarkClassName}`}>
      <span data-zonyx-brand="audio" style={{ color: '#f8f8f2' }}>Audio </span><span data-zonyx-brand="tool" style={{ color: '#39ff14' }}>Tool</span><span data-zonyx-brand="z" style={{ color: '#b34dff' }}>Z</span>
    </span>}
  </span>
);
