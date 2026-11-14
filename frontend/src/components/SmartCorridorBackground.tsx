import React, { useEffect, useRef } from 'react';

interface SmartCorridorBackgroundProps {
  theme?: 'light' | 'dark';
  variant?: 'hero' | 'compact' | 'ambient';
  className?: string;
  interactive?: boolean;
}

interface Node {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  pulseOffset: number;
  pulseSpeed: number;
  color: string;
  isJunction: boolean;
  state: 'green' | 'amber' | 'cyan';
}

interface Packet {
  sourceIdx: number;
  targetIdx: number;
  progress: number;
  speed: number;
  color: string;
  size: number;
}

export const SmartCorridorBackground: React.FC<SmartCorridorBackgroundProps> = ({
  theme = 'light',
  variant = 'hero',
  className = '',
  interactive = true,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    // Accessibility check: reduced motion
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let animationFrameId: number;
    let width = (canvas.width = canvas.offsetWidth || window.innerWidth);
    let height = (canvas.height = canvas.offsetHeight || window.innerHeight);

    // Mouse coordinates with smoothing
    const mouse = {
      x: -1000,
      y: -1000,
      targetX: -1000,
      targetY: -1000,
      radius: variant === 'compact' ? 120 : 180,
    };

    // Node count based on variant & screen size
    const isMobile = width < 768;
    const nodeCount = variant === 'compact' 
      ? (isMobile ? 18 : 28) 
      : variant === 'ambient' 
        ? (isMobile ? 14 : 22) 
        : (isMobile ? 26 : 46);

    const maxConnectionDistance = variant === 'compact' ? 130 : 170;

    // Palette: Crisp vibrant tones for Light, Luminous neon for Dark
    const palette = theme === 'light'
      ? [
          'rgba(5, 150, 105, 0.95)',  // Deep Emerald
          'rgba(13, 148, 136, 0.95)', // Deep Teal
          'rgba(2, 132, 199, 0.95)',  // Bright Sky Blue
          'rgba(37, 99, 235, 0.90)',  // Royal Blue
        ]
      : [
          'rgba(16, 185, 129, 0.9)', // Emerald
          'rgba(6, 182, 212, 0.85)', // Cyan
          'rgba(52, 211, 153, 0.85)', // Light Emerald
          'rgba(59, 130, 246, 0.8)',  // Cobalt Blue
        ];

    // Generate smart nodes
    const nodes: Node[] = [];
    for (let i = 0; i < nodeCount; i++) {
      const isJunction = i % 4 === 0;
      nodes.push({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * (isJunction ? 0.22 : 0.42),
        vy: (Math.random() - 0.5) * (isJunction ? 0.22 : 0.42),
        radius: isJunction ? (isMobile ? 3.2 : 4.5) : (isMobile ? 2.0 : 2.8),
        pulseOffset: Math.random() * Math.PI * 2,
        pulseSpeed: 0.03 + Math.random() * 0.03,
        color: palette[Math.floor(Math.random() * palette.length)],
        isJunction,
        state: Math.random() > 0.2 ? 'green' : 'cyan',
      });
    }

    // Packet transmission along graph
    const packets: Packet[] = [];
    const maxPackets = variant === 'compact' ? 12 : 24;

    const spawnPacket = () => {
      if (packets.length >= maxPackets || nodes.length < 2) return;
      const sourceIdx = Math.floor(Math.random() * nodes.length);
      const candidates: number[] = [];
      const s = nodes[sourceIdx];

      for (let j = 0; j < nodes.length; j++) {
        if (j === sourceIdx) continue;
        const dx = nodes[j].x - s.x;
        const dy = nodes[j].y - s.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < maxConnectionDistance) {
          candidates.push(j);
        }
      }

      if (candidates.length > 0) {
        const targetIdx = candidates[Math.floor(Math.random() * candidates.length)];
        const packetColor = theme === 'light'
          ? (Math.random() > 0.35 ? '#059669' : '#0284c7')
          : (Math.random() > 0.35 ? '#10b981' : '#06b6d4');

        packets.push({
          sourceIdx,
          targetIdx,
          progress: 0,
          speed: 0.007 + Math.random() * 0.013,
          color: packetColor,
          size: theme === 'light' ? 2.8 + Math.random() * 1.5 : 2.2 + Math.random() * 1.5,
        });
      }
    };

    // Pre-populate packets
    for (let i = 0; i < maxPackets / 2; i++) {
      spawnPacket();
      if (packets[i]) packets[i].progress = Math.random();
    }

    // Resize handler
    const handleResize = () => {
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = canvas.width = (canvas.offsetWidth || window.innerWidth) * dpr;
      height = canvas.height = (canvas.offsetHeight || window.innerHeight) * dpr;
      ctx.scale(dpr, dpr);
      width /= dpr;
      height /= dpr;
    };

    handleResize();
    window.addEventListener('resize', handleResize);

    // Mouse movement
    const handleMouseMove = (e: MouseEvent) => {
      if (!interactive || !canvas) return;
      const rect = canvas.getBoundingClientRect();
      mouse.targetX = e.clientX - rect.left;
      mouse.targetY = e.clientY - rect.top;
    };

    const handleMouseLeave = () => {
      mouse.targetX = -1000;
      mouse.targetY = -1000;
    };

    if (interactive && containerRef.current) {
      const container = containerRef.current;
      container.addEventListener('mousemove', handleMouseMove);
      container.addEventListener('mouseleave', handleMouseLeave);
    }

    // Animation Loop
    let lastTime = performance.now();
    let isVisible = true;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          isVisible = entry.isIntersecting;
        });
      },
      { threshold: 0.01 }
    );

    if (containerRef.current) {
      observer.observe(containerRef.current);
    }

    const render = (currentTime: number) => {
      if (document.hidden || !isVisible) {
        animationFrameId = requestAnimationFrame(render);
        return;
      }

      const dt = Math.min((currentTime - lastTime) / 1000, 0.1);
      lastTime = currentTime;

      mouse.x += (mouse.targetX - mouse.x) * 0.1;
      mouse.y += (mouse.targetY - mouse.y) * 0.1;

      ctx.clearRect(0, 0, width, height);

      // 1. Subtle glowing ambient light spots in canvas
      const timeSec = currentTime * 0.001;
      const orb1X = width * 0.25 + Math.sin(timeSec * 0.5) * 60;
      const orb1Y = height * 0.35 + Math.cos(timeSec * 0.4) * 40;
      const grad1 = ctx.createRadialGradient(orb1X, orb1Y, 10, orb1X, orb1Y, width * 0.4);
      grad1.addColorStop(0, theme === 'light' ? 'rgba(16, 185, 129, 0.11)' : 'rgba(16, 185, 129, 0.09)');
      grad1.addColorStop(1, 'rgba(16, 185, 129, 0)');
      ctx.fillStyle = grad1;
      ctx.fillRect(0, 0, width, height);

      const orb2X = width * 0.75 + Math.cos(timeSec * 0.3) * 70;
      const orb2Y = height * 0.65 + Math.sin(timeSec * 0.6) * 50;
      const grad2 = ctx.createRadialGradient(orb2X, orb2Y, 10, orb2X, orb2Y, width * 0.45);
      grad2.addColorStop(0, theme === 'light' ? 'rgba(6, 182, 212, 0.10)' : 'rgba(6, 182, 212, 0.08)');
      grad2.addColorStop(1, 'rgba(6, 182, 212, 0)');
      ctx.fillStyle = grad2;
      ctx.fillRect(0, 0, width, height);

      // 2. Update and draw nodes
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];

        if (!prefersReducedMotion) {
          n.x += n.vx;
          n.y += n.vy;

          if (n.x < -20) n.x = width + 20;
          if (n.x > width + 20) n.x = -20;
          if (n.y < -20) n.y = height + 20;
          if (n.y > height + 20) n.y = -20;

          const dx = n.x - mouse.x;
          const dy = n.y - mouse.y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < mouse.radius && dist > 1) {
            const force = (1 - dist / mouse.radius) * 1.5;
            n.x += (dx / dist) * force;
            n.y += (dy / dist) * force;
          }
        }

        n.pulseOffset += n.pulseSpeed;

        // Draw node
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.radius, 0, Math.PI * 2);
        ctx.fillStyle = n.color;
        if (theme === 'dark') {
          ctx.shadowColor = n.color;
          ctx.shadowBlur = n.isJunction ? 12 : 6;
        } else {
          ctx.shadowColor = 'rgba(5, 150, 105, 0.3)';
          ctx.shadowBlur = n.isJunction ? 8 : 4;
        }
        ctx.fill();
        ctx.shadowBlur = 0;

        // Junction beacon ring
        if (n.isJunction) {
          const ringRadius = n.radius + 3.5 + Math.sin(n.pulseOffset) * 4.5;
          const ringAlpha = Math.max(0, 0.45 - Math.sin(n.pulseOffset) * 0.25);
          ctx.beginPath();
          ctx.arc(n.x, n.y, ringRadius, 0, Math.PI * 2);
          ctx.strokeStyle = n.state === 'green'
            ? (theme === 'light' ? `rgba(5, 150, 105, ${ringAlpha})` : `rgba(16, 185, 129, ${ringAlpha})`)
            : (theme === 'light' ? `rgba(2, 132, 199, ${ringAlpha})` : `rgba(6, 182, 212, ${ringAlpha})`);
          ctx.lineWidth = theme === 'light' ? 1.5 : 1.2;
          ctx.stroke();
        }
      }

      // 3. Connect nodes with corridor arterial lines
      ctx.lineWidth = theme === 'light' ? 1.0 : 0.8;
      for (let i = 0; i < nodes.length; i++) {
        const ni = nodes[i];
        for (let j = i + 1; j < nodes.length; j++) {
          const nj = nodes[j];
          const dx = nj.x - ni.x;
          const dy = nj.y - ni.y;
          const dist = Math.sqrt(dx * dx + dy * dy);

          if (dist < maxConnectionDistance) {
            const baseAlpha = theme === 'light' ? 0.32 : 0.26;
            const alpha = (1 - dist / maxConnectionDistance) * baseAlpha;

            const midX = (ni.x + nj.x) / 2;
            const midY = (ni.y + nj.y) / 2;
            const mDist = Math.sqrt((midX - mouse.x) ** 2 + (midY - mouse.y) ** 2);
            const mouseBoost = mDist < mouse.radius ? (1 - mDist / mouse.radius) * 0.4 : 0;

            ctx.beginPath();
            ctx.moveTo(ni.x, ni.y);
            ctx.lineTo(nj.x, nj.y);
            ctx.strokeStyle = theme === 'light'
              ? `rgba(5, 150, 105, ${Math.min(0.65, alpha + mouseBoost)})`
              : `rgba(16, 185, 129, ${Math.min(1.0, alpha + mouseBoost)})`;
            ctx.stroke();
          }
        }
      }

      // 4. Update and draw fast telemetry packets (priority pulses)
      if (!prefersReducedMotion) {
        if (Math.random() < 0.07) spawnPacket();

        for (let i = packets.length - 1; i >= 0; i--) {
          const p = packets[i];
          p.progress += p.speed;

          const nSrc = nodes[p.sourceIdx];
          const nDst = nodes[p.targetIdx];

          if (!nSrc || !nDst || p.progress >= 1) {
            packets.splice(i, 1);
            continue;
          }

          const curX = nSrc.x + (nDst.x - nSrc.x) * p.progress;
          const curY = nSrc.y + (nDst.y - nSrc.y) * p.progress;

          // Glowing packet dot
          ctx.beginPath();
          ctx.arc(curX, curY, p.size, 0, Math.PI * 2);
          ctx.fillStyle = p.color;
          ctx.shadowColor = p.color;
          ctx.shadowBlur = theme === 'light' ? 6 : 10;
          ctx.fill();
          ctx.shadowBlur = 0;

          // Trailing streak
          const trailLength = 0.09;
          const prevProg = Math.max(0, p.progress - trailLength);
          const prevX = nSrc.x + (nDst.x - nSrc.x) * prevProg;
          const prevY = nSrc.y + (nDst.y - nSrc.y) * prevProg;

          ctx.beginPath();
          ctx.moveTo(prevX, prevY);
          ctx.lineTo(curX, curY);
          ctx.strokeStyle = p.color;
          ctx.lineWidth = theme === 'light' ? 2.0 : 1.5;
          ctx.stroke();
        }
      }

      animationFrameId = requestAnimationFrame(render);
    };

    animationFrameId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(animationFrameId);
      observer.disconnect();
      window.removeEventListener('resize', handleResize);
      if (containerRef.current) {
        containerRef.current.removeEventListener('mousemove', handleMouseMove);
        containerRef.current.removeEventListener('mouseleave', handleMouseLeave);
      }
    };
  }, [variant, interactive, theme]);

  return (
    <div
      ref={containerRef}
      className={`absolute inset-0 overflow-hidden pointer-events-none select-none ${className}`}
      aria-hidden="true"
    >
      {/* 1. Base Gradients (Light vs Dark) */}
      {theme === 'light' ? (
        <div className="absolute inset-0 bg-gradient-to-br from-slate-50 via-emerald-50/40 to-sky-50/50" />
      ) : (
        <div className="absolute inset-0 bg-gradient-to-br from-slate-950 via-[#0a1122] to-[#041d18]" />
      )}

      {/* 2. Layered Radial Ambient Spotlights */}
      <div
        className={`absolute inset-0 ${theme === 'light' ? 'opacity-70' : 'opacity-60'}`}
        style={{
          backgroundImage: theme === 'light'
            ? 'radial-gradient(circle at 18% 22%, rgba(16, 185, 129, 0.18) 0%, transparent 48%), radial-gradient(circle at 82% 75%, rgba(6, 182, 212, 0.16) 0%, transparent 52%), radial-gradient(circle at 50% 90%, rgba(59, 130, 246, 0.12) 0%, transparent 50%)'
            : 'radial-gradient(circle at 18% 22%, rgba(16, 185, 129, 0.22) 0%, transparent 48%), radial-gradient(circle at 82% 75%, rgba(6, 182, 212, 0.2) 0%, transparent 52%), radial-gradient(circle at 50% 90%, rgba(59, 130, 246, 0.15) 0%, transparent 50%)',
        }}
      />

      {/* 3. Tech Cyber Grid Overlay */}
      <div
        className={`absolute inset-0 ${theme === 'light' ? 'opacity-[0.06]' : 'opacity-[0.09]'}`}
        style={{
          backgroundImage: theme === 'light'
            ? `
                linear-gradient(rgba(15, 23, 42, 0.15) 1px, transparent 1px),
                linear-gradient(90deg, rgba(15, 23, 42, 0.15) 1px, transparent 1px)
              `
            : `
                linear-gradient(rgba(255, 255, 255, 0.12) 1px, transparent 1px),
                linear-gradient(90deg, rgba(255, 255, 255, 0.12) 1px, transparent 1px)
              `,
          backgroundSize: '48px 48px',
          maskImage: 'radial-gradient(ellipse at center, rgba(0,0,0,1) 40%, rgba(0,0,0,0.1) 100%)',
          WebkitMaskImage: 'radial-gradient(ellipse at center, rgba(0,0,0,1) 40%, rgba(0,0,0,0.1) 100%)',
        }}
      />

      {/* 4. Canvas-Powered Smart Telemetry Corridor Stream */}
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" />

      {/* 5. Edge Vignette for Soft Clean Focus */}
      <div
        className={`absolute inset-0 pointer-events-none ${
          theme === 'light'
            ? 'bg-gradient-to-t from-slate-100/40 via-transparent to-white/30'
            : 'bg-gradient-to-t from-slate-950/70 via-transparent to-slate-950/40'
        }`}
      />
    </div>
  );
};

export default SmartCorridorBackground;
