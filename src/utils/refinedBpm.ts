import { refineKickAttacks } from '../audio/kickAttack';
import type { AudioDocument } from '../audio/types';

type BpmInfo = AudioDocument['bpmInfo'];

const cache = new WeakMap<object, { channels: Float32Array[]; info: NonNullable<BpmInfo> }>();

/**
 * Renvoie les infos BPM avec les kicks recales au debut de leur attaque.
 * Le resultat est memorise tant que les donnees audio ne changent pas.
 */
export function refinedBpmInfo(doc: Pick<AudioDocument, 'bpmInfo' | 'channels' | 'sampleRate'>): BpmInfo {
  const info = doc.bpmInfo;
  if (!info || info.kickSamples.length === 0) return info;
  // Already adaptively aligned to true attack starts by Mode 1 or Mode 2 — avoid double-shifting
  if (info.attackRefined) return info;
  const hit = cache.get(info);
  if (hit && hit.channels === doc.channels) return hit.info;
  const refined = {
    ...info,
    kickSamples: refineKickAttacks(doc.channels, doc.sampleRate, info.kickSamples),
  };
  cache.set(info, { channels: doc.channels, info: refined });
  return refined;
}
