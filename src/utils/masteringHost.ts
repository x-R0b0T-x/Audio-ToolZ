import { createContext, useContext } from 'react';

export interface MasteringHostConfig {
  minimizeLabel: string;
  onMinimizeFallback: () => void;
  embedded?: boolean;
}

export const MasteringHostContext = createContext<MasteringHostConfig | null>(null);

export function useMasteringHost(): MasteringHostConfig | null {
  return useContext(MasteringHostContext);
}
