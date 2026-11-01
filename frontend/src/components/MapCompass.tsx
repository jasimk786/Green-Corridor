import React from 'react';
import { Compass } from 'lucide-react';

export const MapCompass = () => {
  return (
    <div className="absolute top-4 right-4 z-10 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md p-1 rounded-full shadow-md border border-slate-200/80 dark:border-slate-800 flex flex-col items-center justify-center w-12 h-12 text-slate-700 dark:text-slate-300 pointer-events-none transition-all hover:scale-105">
      <div className="text-[8px] font-extrabold leading-none mb-0.5 text-red-500">N</div>
      <div className="flex items-center justify-between w-full px-1">
        <span className="text-[8px] font-bold leading-none">W</span>
        <Compass className="w-3.5 h-3.5 text-slate-400" />
        <span className="text-[8px] font-bold leading-none">E</span>
      </div>
      <div className="text-[8px] font-bold leading-none mt-0.5">S</div>
    </div>
  );
};
