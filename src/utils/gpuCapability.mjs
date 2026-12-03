const SOFTWARE_GPU_PATTERN = /(microsoft basic render|basic display|llvmpipe|swiftshader|software adapter|vmware|virtualbox|vbox|citrix|parsec|spacedesk|mirage|remote display)/i;
const MODERN_GPU_PATTERN = /(rtx|gtx|geforce|radeon\s*rx|radeon\s*pro|radeon\s*\(tm\)\s*graphics|radeon\s+graphics|intel.*arc|iris\s*xe|apple\s*m\d)/i;

function toFiniteGb(value) {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

function normalizeEntries(raw) {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [raw] : [];
  return list
    .filter((entry) => entry && typeof entry === 'object')
    .map((entry) => ({
      name: String(entry.Nom ?? entry.Name ?? entry.name ?? '').trim(),
      dedicatedGb: toFiniteGb(entry.MemoireDedieeGo ?? entry.dedicatedGb),
      sharedGb: toFiniteGb(entry.MemoirePartageableGo ?? entry.sharedGb),
    }))
    .filter((entry) => entry.name.length > 0);
}

export function isCapableGpuEntry(entry) {
  if (!entry || !entry.name) return false;
  if (SOFTWARE_GPU_PATTERN.test(entry.name)) return false;
  if (entry.dedicatedGb >= 2) return true;
  if (entry.dedicatedGb >= 0.5 && entry.sharedGb >= 4) return true;
  if (entry.sharedGb >= 4 && MODERN_GPU_PATTERN.test(entry.name)) return true;
  return false;
}

export function assessGpuCapability(raw) {
  const entries = normalizeEntries(raw);
  if (!entries.length) {
    return { checked: true, capable: false, name: '', dedicatedGb: 0, sharedGb: 0 };
  }
  const hardware = entries.filter((entry) => !SOFTWARE_GPU_PATTERN.test(entry.name));
  const pool = hardware.length ? hardware : entries;
  const best = [...pool].sort(
    (a, b) => (b.dedicatedGb - a.dedicatedGb) || (b.sharedGb - a.sharedGb)
  )[0];
  return {
    checked: true,
    capable: isCapableGpuEntry(best),
    name: best.name,
    dedicatedGb: best.dedicatedGb,
    sharedGb: best.sharedGb,
  };
}

export function assessWebGlRenderer(renderer) {
  const clean = String(renderer ?? '').trim();
  if (!clean) {
    return { checked: true, capable: false, name: '', dedicatedGb: 0, sharedGb: 0 };
  }
  if (SOFTWARE_GPU_PATTERN.test(clean)) {
    return { checked: true, capable: false, name: clean, dedicatedGb: 0, sharedGb: 0 };
  }
  const capable = /(nvidia|geforce|rtx|gtx|amd|radeon|intel|arc|iris|apple)/i.test(clean);
  return { checked: true, capable, name: clean, dedicatedGb: 0, sharedGb: 0 };
}
