import type React from 'react';

type Props = { fraction: number; count: number; center: number; inner: number; outer: number };

/**
 * Graduations de potentiomètre unifiées Audio ToolZ :
 * modèle physique d'une diode verte très lumineuse glissant sous une feuille ajourée
 * (chaque cran est une fente découpée laissant passer la lumière et le Bloom selon la distance).
 *
 * - Cran au-dessus de la diode (`dist = 0`) : cœur incandescent blanc-vert + fort Bloom vert multicouche.
 * - Crans immédiatement voisins : vert néon bien visible avec Bloom doux mais nettement moins fort que le pic.
 * - Potards à peu de crans (`count <= 5`, ex. Panoramique 3 crans) : extinction totale à `dist >= 1`
 *   (à droite -> haut et gauche éteints) et fondu continu en glissant vers le haut puis vers la gauche.
 * - Crans éloignés : blanc pur (#ffffff), sans aucun halo vert.
 */
export function KnobTicks({ fraction, count, center, inner, outer }: Props) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(fraction) ? fraction : 0));
  const maxIdx = Math.max(0, count - 1);
  const pos = clamped * maxIdx;
  const selected = Math.round(pos);
  const radius = (inner + outer) / 2;
  const pointAt = (angle: number) => {
    const radians = (angle * Math.PI) / 180;
    return {
      x: center + radius * Math.sin(radians),
      y: center - radius * Math.cos(radians),
    };
  };
  const start = pointAt(-135);
  const trackEnd = pointAt(135);
  const activeEnd = pointAt(-135 + clamped * 270);
  const point = ({ x, y }: { x: number; y: number }) => `${x.toFixed(2)} ${y.toFixed(2)}`;
  const trackPath = `M ${point(start)} A ${radius} ${radius} 0 1 1 ${point(trackEnd)}`;
  const activePath =
    clamped > 0
      ? `M ${point(start)} A ${radius} ${radius} 0 ${clamped > 2 / 3 ? 1 : 0} 1 ${point(activeEnd)}`
      : '';

  return (
    <>
      <path
        data-zonyx-metal-track=""
        d={trackPath}
        fill="none"
        stroke="#4b1a08"
        strokeWidth={4}
        strokeLinecap="round"
        opacity={0}
      />
      {activePath && (
        <path
          data-zonyx-metal-fill=""
          d={activePath}
          fill="none"
          stroke="#ff4a00"
          strokeWidth={4}
          strokeLinecap="round"
          opacity={0}
        />
      )}
      {Array.from({ length: count }, (_, i) => {
        const a = ((-135 + (i * 270) / Math.max(1, maxIdx)) * Math.PI) / 180;
        const dist = Math.abs(i - pos);

        // Portée optique de la diode sous la feuille :
        // - Potards <= 5 crans (ex. Panoramique 3 crans) : 0 strict dès dist >= 1, fondu doux entre 0 et 1
        // - Potards >= 6 crans (11, 15, 21 crans) : illumine 2 crans à gauche et 2 crans à droite du cran actif
        //   (dist=0 -> 1.00, dist=1 -> ~0.69, dist=2 -> ~0.22, dist >= 2.85 -> 0)
        const glow =
          count <= 5
            ? dist >= 0.99
              ? 0
              : Math.pow(1 - dist / 0.99, 1.45)
            : dist >= 2.85
              ? 0
              : Math.exp(-(dist * dist) / 2.65);

        const tickState = i === selected ? 'selected' : Math.abs(i - selected) === 1 ? 'neighbor' : 'idle';

        // Couleur du trait :
        // - Au loin (glow <= 0.03) : blanc pur #ffffff
        // - Voisins (glow ~0.15..0.75) : vert néon vif #39ff14
        // - Plein centre sous la diode (glow > 0.75) : cœur sur-exposé tirant vers le blanc-vert incandescent (#caffbc)
        let stroke = '#ffffff';
        if (glow > 0.03) {
          if (glow <= 0.72) {
            const t = Math.min(1, glow / 0.72);
            const r = Math.round(255 + (57 - 255) * t);
            const b = Math.round(255 + (20 - 255) * t);
            stroke = `rgb(${r}, 255, ${b})`;
          } else {
            const hot = (glow - 0.72) / 0.28; // 0..1 au cœur de la diode
            const r = Math.round(57 + (205 - 57) * hot);
            const b = Math.round(20 + (192 - 20) * hot);
            stroke = `rgb(${r}, 255, ${b})`;
          }
        }

        // Bloom multicouche continu : très puissant sur le cran actif, doux et bien visible sur les voisins
        let filter = 'none';
        if (glow > 0.035) {
          const core = Math.max(0, (glow - 0.55) / 0.45);
          const r1 = (2.0 + glow * 4.5).toFixed(2);
          const a1 = Math.min(1, glow * 1.15).toFixed(2);
          const r2 = (5.0 + glow * 11.0).toFixed(2);
          const a2 = Math.min(0.95, glow * glow * 1.05).toFixed(2);
          const r3 = (10.0 + glow * 18.0).toFixed(2);
          const a3 = Math.min(0.78, Math.pow(glow, 2.4) * 0.85).toFixed(2);

          const layers: string[] = [];
          if (core > 0.05) {
            layers.push(`drop-shadow(0 0 ${(1.2 + core * 1.8).toFixed(2)}px rgba(255, 255, 255, ${(core * 0.95).toFixed(2)}))`);
          }
          layers.push(`drop-shadow(0 0 ${r1}px rgba(var(--th-halo-rgb, 57, 255, 20), ${a1}))`);
          layers.push(`drop-shadow(0 0 ${r2}px rgba(var(--th-halo-rgb, 57, 255, 20), ${a2}))`);
          if (glow > 0.35) {
            layers.push(`drop-shadow(0 0 ${r3}px rgba(var(--th-halo-rgb, 57, 255, 20), ${a3}))`);
          }
          filter = layers.join(' ');
        }

        const opacity = 0.68 + 0.32 * glow;

        return (
          <line
            key={i}
            data-zonyx-tick={tickState}
            data-zonyx-distance={Math.abs(i - selected)}
            data-zonyx-range-lit={i <= pos ? 'true' : 'false'}
            data-zonyx-smooth="1"
            style={
              {
                '--zm-tick-stroke': stroke,
                '--zm-tick-filter': filter,
                '--zm-tick-opacity': opacity.toFixed(3),
              } as React.CSSProperties
            }
            x1={center + inner * Math.sin(a)}
            y1={center - inner * Math.cos(a)}
            x2={center + outer * Math.sin(a)}
            y2={center - outer * Math.cos(a)}
          />
        );
      })}
    </>
  );
}
