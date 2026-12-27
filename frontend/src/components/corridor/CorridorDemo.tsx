import { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { buildJunction } from './scene';
import { chapters, duration, junctionAt } from './timeline';

export function CorridorDemo({ preview = false }: { preview?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [playing, setPlaying] = useState(!reduced);
  const [time, setTime] = useState(reduced ? 6 : 0);
  const [fallback, setFallback] = useState(false);
  const clock = useRef(time);
  const running = useRef(playing);
  const state = junctionAt(time);
  function seek(value: number) {
    clock.current = value;
    setTime(value);
  }
  function play(value: boolean) {
    running.current = value;
    setPlaying(value);
  }
  useEffect(() => {
    const el = canvas.current!;
    let scene: ReturnType<typeof buildJunction> | undefined;
    let frame = 0;
    let last = 0;
    let lastUpdate = -1;
    function render(now: number) {
      if (running.current && last) clock.current = (clock.current + Math.min(.25, (now-last)/1000)) % duration;
      last = now;
      scene?.draw(clock.current);
      if (Math.abs(clock.current-lastUpdate) > .075) {
        setTime(clock.current);
        lastUpdate = clock.current;
      }
      frame = requestAnimationFrame(render);
    }
    const observer = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame);
      if (!entry.isIntersecting) return;
      if (!scene && !fallback) {
        try { scene = buildJunction(el); }
        catch (err) { console.error(err); setFallback(true); }
      }
      last = 0;
      frame = requestAnimationFrame(render);
    });
    observer.observe(el);
    return () => { observer.disconnect(); cancelAnimationFrame(frame); scene?.dispose(); };
  }, [fallback]);
  if (preview) return (
    <div className="relative mx-auto w-full max-w-lg overflow-hidden rounded-2xl border-4 border-white bg-slate-950 text-white shadow-xl">
      <canvas ref={canvas} aria-label="3D ambulance priority simulation" className="block w-full h-[clamp(340px,32vw,420px)]" />
      <div className="absolute left-3 top-3 rounded-lg bg-slate-950/90 px-3 py-2 text-xs font-semibold tabular-nums">
        {state.cleared ? 'Junction clear' : state.distance ? state.distance + ' m to signal' : 'Crossing'}
      </div>
      <button type="button" className="absolute right-3 top-3 grid size-11 place-items-center rounded-full bg-slate-950/90" aria-label={playing?'Pause preview':'Play preview'} onClick={()=>play(!playing)}>
        {playing?<Pause size={17}/>:<Play size={17}/>}
      </button>
      {fallback && <p className="absolute inset-x-4 top-1/3 text-center">Enable WebGL to view the 3D preview.</p>}
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950 via-slate-950/80 to-transparent px-5 pb-4 pt-10">
        <p className="text-xs font-semibold uppercase tracking-widest text-emerald-300">3D simulation</p>
        <p className="mt-1 text-sm font-semibold">{state.caption}</p>
      </div>
    </div>
  );
  return <section id="junction-demo" className="scroll-mt-16 bg-slate-950 text-white px-3 py-12 sm:px-8 lg:py-16">
    <div className="mx-auto max-w-6xl">
      <p className="text-xs font-semibold tracking-[.19em] uppercase text-emerald-300">3D simulation · Four-way junction</p>
      <h2 className="mt-3 mb-6 text-3xl sm:text-4xl font-semibold tracking-tight">Making way for an ambulance</h2>
      <div className="grid gap-0 overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 lg:grid-cols-[1fr_290px]">
        <div className="relative min-w-0">
          <canvas ref={canvas} aria-label="Ambulance heading north from the south approach" className="block w-full h-[390px] sm:h-[480px] lg:h-full lg:min-h-[490px]" />
          <div className="absolute left-3 top-3 rounded-lg border border-white/20 bg-slate-950/90 px-3 py-2 text-xs font-semibold tabular-nums">
            <span className={state.priority ? 'text-emerald-300' : 'text-white'}>
              {state.cleared ? 'Junction clear' : state.distance ? state.distance + ' m to signal' : 'Crossing'}
            </span>
            <span className="ml-2 text-slate-300">&middot; 36 km/h</span>
          </div>
          {fallback && <p className="absolute inset-x-4 top-1/3 text-center">3D rendering unavailable. Enable WebGL to view the vehicles. Signal playback is available below.</p>}
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950 via-slate-950/80 to-transparent px-4 pt-12 pb-4 sm:px-6">
            <p className="font-semibold text-base sm:text-xl">{state.caption}</p>
            <div className="flex items-center gap-2 mt-2">
              <button className="grid place-items-center size-11 rounded-full bg-emerald-300 text-slate-950 shrink-0" aria-label={playing?'Pause simulation':'Play simulation'} onClick={()=>play(!playing)}>{playing?<Pause size={18}/>:<Play size={18}/>}</button>
              <button className="grid place-items-center size-11 shrink-0" aria-label="Replay simulation" onClick={()=>{seek(0);play(true);}}><RotateCcw size={18}/></button>
              <input type="range" min={0} max={duration} step={.05} value={time} aria-label="Simulation time" onChange={e=>{play(false);seek(Number(e.target.value));}} className="h-11 flex-1 min-w-0 accent-emerald-300"/>
              <span className="font-mono text-xs tabular-nums">0:{String(Math.floor(time)).padStart(2,'0')} / 0:20</span>
            </div>
          </div>
        </div>
        <div className="p-5 sm:p-6">
          <div className="space-y-2">
            {chapters.map((item,i)=><button key={item.title} aria-pressed={state.chapter===i} className={'flex items-center w-full text-sm font-semibold rounded-lg px-4 h-12 gap-3 border '+(state.chapter===i?'text-emerald-200 bg-emerald-400/10 border-emerald-400/50':'border-slate-700 hover:bg-slate-800')} onClick={()=>{seek(item.time);play(true);}}><span className="font-mono text-xs opacity-70">0{i+1}</span>{item.title}</button>)}
          </div>
          <h3 className="mt-7 mb-2 text-xs text-slate-400 uppercase tracking-widest">Approach signals</h3>
          {state.signals.map(s=><div key={s.direction} className="flex h-10 items-center gap-2 border-b border-slate-800 text-sm">
            <span className="mr-auto">{s.direction}</span>
            <span className="capitalize text-xs text-slate-300">{s.lamp}{s.blue?' + blue':''}</span>
            <span className="size-3 rounded-full" style={{background:s.lamp==='green'?'#00ff84':s.lamp==='amber'?'#ffc027':'#ff3048'}}/>
            <span className={'size-3 rounded-full '+(s.blue?'bg-blue-500':'bg-slate-700')}/>
          </div>)}
          <p className="mt-4 text-xs leading-relaxed text-slate-400">At 100 m, the ambulance gets green and blue. The other three approaches stay red and blue until it clears the junction.</p>
        </div>
      </div>
    </div>
  </section>;
}
