import React, { useEffect } from 'react';

export const RegionFrame: React.FC = () => {
  useEffect(() => {
    document.documentElement.classList.add('transparent-page');
    return () => document.documentElement.classList.remove('transparent-page');
  }, []);

  return (
    <div className="region-frame-root" aria-hidden="true">
      <div className="region-frame-box" />
    </div>
  );
};
