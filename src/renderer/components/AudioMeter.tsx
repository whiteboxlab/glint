import React from 'react';
import { AUDIO_METER_FLOOR_DB } from '../../shared/constants';
import { dbToNormalized } from '../../shared/utils';

interface AudioMeterProps {
  db: number;
  peakDb: number;
  active: boolean;
}

const SEGMENTS = 18;

export const AudioMeter: React.FC<AudioMeterProps> = ({ db, peakDb, active }) => {
  const norm = active ? dbToNormalized(db, AUDIO_METER_FLOOR_DB) : 0;
  const peakNorm = active ? dbToNormalized(peakDb, AUDIO_METER_FLOOR_DB) : 0;
  const litCount = Math.round(norm * SEGMENTS);
  const peakIdx = peakNorm > 0.04 ? Math.min(SEGMENTS - 1, Math.floor(peakNorm * SEGMENTS)) : -1;

  return (
    <div className="meter-bar" aria-hidden="true">
      {Array.from({ length: SEGMENTS }).map((_, idx) => {
        let cls = 'meter-seg';
        if (idx < litCount) {
          if (idx >= 15) cls += ' lit-high';
          else if (idx >= 12) cls += ' lit-mid';
          else cls += ' lit-low';
        } else if (idx === peakIdx) {
          cls += ' peak';
        }
        return <span key={idx} className={cls} />;
      })}
    </div>
  );
};
