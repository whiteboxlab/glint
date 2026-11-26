import React from 'react';
import { AUDIO_METER_FLOOR_DB } from '../../shared/constants';
import { dbToNormalized } from '../../shared/utils';

interface AudioMeterProps {
  db: number;
  active: boolean;
}

const SEGMENTS = 18;

export const AudioMeter: React.FC<AudioMeterProps> = ({ db, active }) => {
  const norm = active ? dbToNormalized(db, AUDIO_METER_FLOOR_DB) : 0;
  const litCount = Math.round(norm * SEGMENTS);

  return (
    <div className="meter-bar" aria-hidden="true">
      {Array.from({ length: SEGMENTS }).map((_, idx) => {
        let cls = 'meter-seg';
        if (idx < litCount) {
          if (idx >= 15) cls += ' lit-high';
          else if (idx >= 12) cls += ' lit-mid';
          else cls += ' lit-low';
        }
        return <span key={idx} className={cls} />;
      })}
    </div>
  );
};
