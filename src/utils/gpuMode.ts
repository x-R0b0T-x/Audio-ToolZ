import { setGpuBloomEnabled, useGpuBloom } from './gpuBloom';

let webgl2Support: boolean | null = null;

export function isWebGL2Available(): boolean {
  if (webgl2Support !== null) return webgl2Support;
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    webgl2Support = Boolean(gl);
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return webgl2Support;
  } catch {
    webgl2Support = false;
    return false;
  }
}

export function useGpuMode(): [boolean, (enabled: boolean) => void] {
  const { active, setEnabled } = useGpuBloom();
  return [active, setEnabled];
}

export function writeGpuEnabled(enabled: boolean): void {
  setGpuBloomEnabled(enabled);
}
