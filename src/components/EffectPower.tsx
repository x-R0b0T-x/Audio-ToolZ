import { useEffectPower } from '../utils/effectPower';

export function EffectPower() {
  const { on, toggle } = useEffectPower();
  const label = on ? 'Effet actif : cliquer pour le désactiver' : 'Effet désactivé : cliquer pour le réactiver';
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      title={label}
      className={`zonyx-power ${on ? 'is-on' : 'is-off'}`}
      onClick={toggle}
    >
      <span className="zonyx-power-thumb" aria-hidden="true" />
    </button>
  );
}
