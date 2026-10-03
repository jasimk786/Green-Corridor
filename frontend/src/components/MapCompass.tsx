import React from 'react';
import { Compass } from 'lucide-react';

export const MapCompass = () => {
  return (
    <div className="absolute top-4 right-4 z-[400] bg-white/95 backdrop-blur-md p-1 rounded-full shadow-lg border border-slate-200/60 flex flex-col items-center justify-center w-14 h-14 text-slate-700 pointer-events-none transition-all hover:scale-105">
      <div className="text-[9px] font-extrabold leading-none mb-0.5 text-red-500">N</div>
      <div className="flex items-center justify-between w-full px-1.5">
        <span className="text-[9px] font-bold leading-none">W</span>
        <Compass className="w-4 h-4 text-slate-400" />
        <span className="text-[9px] font-bold leading-none">E</span>
      </div>
      <div className="text-[9px] font-bold leading-none mt-0.5">S</div>
    </div>
  );
};
