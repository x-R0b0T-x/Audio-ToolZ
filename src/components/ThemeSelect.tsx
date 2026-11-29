import { useI18n } from '../i18n';
import { THEMES, useTheme, type Theme } from '../utils/theme';

export function ThemeSelect() {
  const { t } = useI18n();
  const { theme, setTheme } = useTheme();
  return (
    <label className="theme-select" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
      <span>{t('settings.theme')}</span>
      <select value={theme} onChange={(e) => setTheme(e.target.value as Theme)}>
        {THEMES.map((id) => (
          <option key={id} value={id}>
            {t(`theme.${id}`)}
          </option>
        ))}
      </select>
    </label>
  );
}
