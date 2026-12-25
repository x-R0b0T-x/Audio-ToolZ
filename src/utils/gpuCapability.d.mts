export interface GpuCapabilityInfo {
  checked: boolean;
  capable: boolean;
  name: string;
  dedicatedGb: number;
  sharedGb: number;
}

export function isCapableGpuEntry(entry: {
  name: string;
  dedicatedGb: number;
  sharedGb: number;
}): boolean;
export function assessGpuCapability(raw: unknown): GpuCapabilityInfo;
export function assessWebGlRenderer(renderer: unknown): GpuCapabilityInfo;
