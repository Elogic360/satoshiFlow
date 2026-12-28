import { useEffect, useRef } from 'react';
import { usePrefersReducedMotion } from './hooks.js';

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface Node3D {
  id: string;
  label: string;
  sub: string;
  pos: Vec3;
  color: string;
  accent: string;
  glyph: '$' | '₿' | '⚡';
  radius: number;
  labelDir: 'left' | 'right' | 'below' | 'above';
}

interface Edge3D {
  from: string;
  to: string;
  width: number;
  color: string;
  dash?: boolean;
}

interface Packet {
  edgeIndex: number;
  t: number;
  speed: number;
  glyph: '$' | '₿';
  size: number;
}

interface Motif {
  glyph: '$' | '₿';
  pos: Vec3;
  phase: number;
  drift: number;
  size: number;
  alpha: number;
}

const NODES: Node3D[] = [
  {
    id: 'customer',
    label: 'Customer Wallet',
    sub: 'Fiat intent $',
    pos: { x: -1.85, y: 0.28, z: 0.1 },
    color: '#1e293b',
    accent: '#94a3b8',
    glyph: '$',
    radius: 0.36,
    labelDir: 'below',
  },
  {
    id: 'route',
    label: 'Atomic Split',
    sub: 'Lightning Route',
    pos: { x: 0, y: 0.08, z: 0 },
    color: '#0f172a',
    accent: '#f7931a',
    glyph: '⚡',
    radius: 0.4,
    labelDir: 'above',
  },
  {
    id: 'merchant',
    label: 'Merchant Node',
    sub: '99.5% direct ₿',
    pos: { x: 1.75, y: 0.58, z: 0.18 },
    color: '#111827',
    accent: '#f7931a',
    glyph: '₿',
    radius: 0.38,
    labelDir: 'above',
  },
  {
    id: 'fee',
    label: 'Fee Channel',
    sub: '0.5% separate ₿',
    pos: { x: 1.45, y: -0.78, z: -0.28 },
    color: '#1a1d21',
    accent: '#cbd5e1',
    glyph: '₿',
    radius: 0.3,
    labelDir: 'below',
  },
];

const EDGES: Edge3D[] = [
  { from: 'customer', to: 'route', width: 2.2, color: 'rgba(148,163,184,0.55)' },
  { from: 'route', to: 'merchant', width: 3, color: 'rgba(247,147,26,0.72)' },
  { from: 'route', to: 'fee', width: 1.5, color: 'rgba(203,213,225,0.45)', dash: true },
];

function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function lerp(a: Vec3, b: Vec3, t: number): Vec3 {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}

function rotateY(v: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: v.x * c - v.z * s, y: v.y, z: v.x * s + v.z * c };
}

function rotateX(v: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: v.x, y: v.y * c - v.z * s, z: v.y * s + v.z * c };
}

function project(v: Vec3, width: number, height: number, focal = 480): { x: number; y: number; s: number } {
  const depth = v.z + 5.8;
  const scaleFactor = focal / Math.max(depth, 0.2);
  const fit = Math.min(1, width / 560);
  return {
    x: width * 0.5 + v.x * scaleFactor * 0.82 * fit,
    y: height * 0.5 - v.y * scaleFactor * 0.82 * fit,
    s: scaleFactor * fit,
  };
}

function createPackets(): Packet[] {
  return [
    { edgeIndex: 0, t: 0.08, speed: 0.22, glyph: '$', size: 10 },
    { edgeIndex: 0, t: 0.62, speed: 0.18, glyph: '$', size: 8 },
    { edgeIndex: 1, t: 0.2, speed: 0.28, glyph: '₿', size: 11 },
    { edgeIndex: 1, t: 0.7, speed: 0.24, glyph: '₿', size: 9 },
    { edgeIndex: 2, t: 0.35, speed: 0.16, glyph: '₿', size: 7 },
  ];
}

function createMotifs(): Motif[] {
  return [
    { glyph: '$', pos: { x: -0.95, y: 1.05, z: -0.55 }, phase: 0.2, drift: 0.35, size: 16, alpha: 0.22 },
    { glyph: '₿', pos: { x: 0.75, y: 1.1, z: -0.35 }, phase: 1.1, drift: 0.42, size: 18, alpha: 0.26 },
    { glyph: '$', pos: { x: 1.15, y: -0.15, z: 0.7 }, phase: 2.0, drift: 0.28, size: 12, alpha: 0.16 },
    { glyph: '₿', pos: { x: -1.35, y: -0.7, z: 0.4 }, phase: 2.8, drift: 0.38, size: 14, alpha: 0.18 },
    { glyph: '$', pos: { x: 0.15, y: -1.15, z: -0.75 }, phase: 3.4, drift: 0.3, size: 11, alpha: 0.14 },
    { glyph: '₿', pos: { x: -0.35, y: 0.78, z: 0.95 }, phase: 4.1, drift: 0.33, size: 13, alpha: 0.2 },
  ];
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export function RoutingTopology3D() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const reducedMotion = usePrefersReducedMotion();
  const pointerRef = useRef({ x: 0, y: 0, targetX: 0, targetY: 0 });
  const hoverRef = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }

    const packets = createPackets();
    const motifs = createMotifs();
    const nodeMap = new Map(NODES.map((node) => [node.id, node]));
    let frame = 0;
    let running = true;
    let last = performance.now();
    let time = 0;

    const resize = () => {
      const parent = canvas.parentElement;
      const cssWidth = parent?.clientWidth ?? 640;
      const cssHeight = Math.max(300, Math.min(460, Math.round(cssWidth * (cssWidth < 520 ? 0.86 : 0.68))));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(cssWidth * dpr);
      canvas.height = Math.round(cssHeight * dpr);
      canvas.style.width = `${cssWidth}px`;
      canvas.style.height = `${cssHeight}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const drawGrid = (width: number, height: number, rotY: number, rotX: number) => {
      ctx.save();
      ctx.strokeStyle = 'rgba(148,163,184,0.07)';
      ctx.lineWidth = 1;
      for (let i = -3; i <= 3; i += 1) {
        const a = project(rotateX(rotateY({ x: i * 0.5, y: -1.35, z: -1.8 }, rotY), rotX), width, height);
        const b = project(rotateX(rotateY({ x: i * 0.5, y: -1.35, z: 1.8 }, rotY), rotX), width, height);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      for (let i = -3; i <= 3; i += 1) {
        const a = project(rotateX(rotateY({ x: -1.8, y: -1.35, z: i * 0.5 }, rotY), rotX), width, height);
        const b = project(rotateX(rotateY({ x: 1.8, y: -1.35, z: i * 0.5 }, rotY), rotX), width, height);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.restore();
    };

    const drawEdge = (
      from: Node3D,
      to: Node3D,
      edge: Edge3D,
      width: number,
      height: number,
      rotY: number,
      rotX: number,
    ) => {
      const a = project(rotateX(rotateY(from.pos, rotY), rotX), width, height);
      const b = project(rotateX(rotateY(to.pos, rotY), rotX), width, height);
      const mid = {
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2 - 16 * (edge.dash ? -0.35 : 1),
      };

      ctx.save();
      ctx.strokeStyle = edge.color;
      ctx.lineWidth = edge.width;
      ctx.lineCap = 'round';
      if (edge.dash) {
        ctx.setLineDash([5, 7]);
      }
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(mid.x, mid.y, b.x, b.y);
      ctx.stroke();

      if (!edge.dash) {
        ctx.globalAlpha = 0.16;
        ctx.lineWidth = edge.width + 5;
        ctx.stroke();
      }
      ctx.restore();
    };

    const drawLabelPill = (text: string, x: number, y: number, muted = false) => {
      ctx.save();
      ctx.font = `600 11px Outfit, sans-serif`;
      const metrics = ctx.measureText(text);
      const padX = 8;
      const h = 18;
      const w = metrics.width + padX * 2;
      const left = x - w / 2;
      const top = y - h / 2;
      ctx.fillStyle = 'rgba(2,6,23,0.78)';
      ctx.strokeStyle = 'rgba(148,163,184,0.22)';
      ctx.lineWidth = 1;
      roundRectPath(ctx, left, top, w, h, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = muted ? 'rgba(148,163,184,0.95)' : 'rgba(248,250,252,0.95)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x, y + 0.5);
      ctx.restore();
    };

    const drawNode = (node: Node3D, width: number, height: number, rotY: number, rotX: number, pulse: number) => {
      const rotated = rotateX(rotateY(node.pos, rotY), rotX);
      const p = project(rotated, width, height);
      const r = Math.max(14, Math.min(28, node.radius * p.s * 0.075));
      const lift = hoverRef.current ? 1.03 : 1;

      ctx.save();
      ctx.fillStyle = 'rgba(2,6,23,0.32)';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + r * 1.1, r * 0.9, r * 0.24, 0, 0, Math.PI * 2);
      ctx.fill();

      const gradient = ctx.createRadialGradient(p.x - r * 0.35, p.y - r * 0.4, r * 0.1, p.x, p.y, r * lift);
      gradient.addColorStop(0, '#334155');
      gradient.addColorStop(0.45, node.color);
      gradient.addColorStop(1, '#020617');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * lift, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = node.accent;
      ctx.globalAlpha = 0.55 + pulse * 0.2;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.globalAlpha = 1;

      ctx.fillStyle = node.glyph === '$' ? '#e2e8f0' : node.accent;
      ctx.font = `700 ${Math.max(13, r * 0.9)}px "Fraunces", Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(node.glyph, p.x, p.y + 1);

      let labelX = p.x;
      let labelY = p.y + r + 16;
      let subY = labelY + 18;
      if (node.labelDir === 'above') {
        labelY = p.y - r - 28;
        subY = labelY + 18;
      } else if (node.labelDir === 'left') {
        labelX = p.x - r - 8;
        labelY = p.y - 8;
        subY = labelY + 18;
      } else if (node.labelDir === 'right') {
        labelX = p.x + r + 8;
        labelY = p.y - 8;
        subY = labelY + 18;
      }

      drawLabelPill(node.label, labelX, labelY, false);
      drawLabelPill(node.sub, labelX, subY, true);
      ctx.restore();
    };

    const drawPacket = (
      packet: Packet,
      width: number,
      height: number,
      rotY: number,
      rotX: number,
    ) => {
      const edge = EDGES[packet.edgeIndex];
      if (!edge) {
        return;
      }
      const from = nodeMap.get(edge.from);
      const to = nodeMap.get(edge.to);
      if (!from || !to) {
        return;
      }

      const curveBias = edge.dash ? 0.1 : -0.24;
      const along = lerp(from.pos, to.pos, packet.t);
      const lifted = add(along, { x: 0, y: Math.sin(packet.t * Math.PI) * -0.18 + curveBias * 0.18, z: 0 });
      const p = project(rotateX(rotateY(lifted, rotY), rotX), width, height);

      ctx.save();
      ctx.fillStyle = packet.glyph === '$' ? 'rgba(226,232,240,0.95)' : 'rgba(247,147,26,0.95)';
      ctx.shadowColor = packet.glyph === '$' ? 'rgba(148,163,184,0.5)' : 'rgba(247,147,26,0.5)';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(p.x, p.y, packet.size * 0.52, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = packet.glyph === '$' ? '#0f172a' : '#1a1d21';
      ctx.font = `700 ${packet.size}px "Fraunces", Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(packet.glyph, p.x, p.y + 0.5);
      ctx.restore();
    };

    const drawMotif = (motif: Motif, width: number, height: number, rotY: number, rotX: number, t: number) => {
      const wobble = {
        x: Math.sin(t * motif.drift + motif.phase) * 0.1,
        y: Math.cos(t * motif.drift * 0.8 + motif.phase) * 0.08,
        z: Math.sin(t * 0.4 + motif.phase) * 0.12,
      };
      const p = project(rotateX(rotateY(add(motif.pos, wobble), rotY), rotX), width, height);
      ctx.save();
      ctx.globalAlpha = motif.alpha;
      ctx.fillStyle = motif.glyph === '$' ? '#cbd5e1' : '#f7931a';
      ctx.font = `600 ${motif.size * (p.s / 95)}px "Fraunces", Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(motif.glyph, p.x, p.y);
      ctx.restore();
    };

    const render = (now: number) => {
      if (!running) {
        return;
      }
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!reducedMotion) {
        time += dt;
      }

      const pointer = pointerRef.current;
      pointer.x += (pointer.targetX - pointer.x) * 0.08;
      pointer.y += (pointer.targetY - pointer.y) * 0.08;

      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      const rotY = pointer.x * 0.4 + (reducedMotion ? -0.16 : Math.sin(time * 0.18) * 0.05 - 0.16);
      const rotX = pointer.y * 0.24 + 0.2;

      ctx.clearRect(0, 0, width, height);

      const bg = ctx.createRadialGradient(width * 0.55, height * 0.35, 20, width * 0.5, height * 0.5, width * 0.7);
      bg.addColorStop(0, 'rgba(247,147,26,0.08)');
      bg.addColorStop(0.45, 'rgba(15,23,42,0.15)');
      bg.addColorStop(1, 'rgba(2,6,23,0)');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      drawGrid(width, height, rotY, rotX);

      for (const motif of motifs) {
        drawMotif(motif, width, height, rotY, rotX, time);
      }

      for (const edge of EDGES) {
        const from = nodeMap.get(edge.from);
        const to = nodeMap.get(edge.to);
        if (from && to) {
          drawEdge(from, to, edge, width, height, rotY, rotX);
        }
      }

      if (!reducedMotion) {
        for (const packet of packets) {
          packet.t += packet.speed * dt;
          if (packet.t > 1) {
            packet.t -= 1;
            if (packet.edgeIndex === 0) {
              packet.glyph = packet.glyph === '$' ? '₿' : '$';
            }
          }
          drawPacket(packet, width, height, rotY, rotX);
        }
      } else {
        for (const packet of packets) {
          drawPacket(packet, width, height, rotY, rotX);
        }
      }

      const ordered = [...NODES].sort((a, b) => {
        const az = rotateX(rotateY(a.pos, rotY), rotX).z;
        const bz = rotateX(rotateY(b.pos, rotY), rotX).z;
        return az - bz;
      });

      const pulse = reducedMotion ? 0.5 : (Math.sin(time * 2.2) + 1) * 0.5;
      for (const node of ordered) {
        drawNode(node, width, height, rotY, rotX, pulse);
      }

      if (width >= 420) {
        ctx.save();
        ctx.fillStyle = 'rgba(15,23,42,0.72)';
        ctx.strokeStyle = 'rgba(148,163,184,0.2)';
        ctx.lineWidth = 1;
        const chipW = Math.min(340, width - 24);
        const chipX = (width - chipW) / 2;
        const chipY = height - 30;
        roundRectPath(ctx, chipX, chipY, chipW, 22, 7);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = 'rgba(226,232,240,0.92)';
        ctx.font = '500 10px Outfit, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('$ intent → atomic split → ₿ merchant 99.5% + fee 0.5%', width / 2, chipY + 11);
        ctx.restore();
      }

      if (!reducedMotion) {
        frame = requestAnimationFrame(render);
      }
    };

    resize();
    render(performance.now());

    const onResize = () => {
      resize();
      if (reducedMotion) {
        last = performance.now();
        render(last);
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((event.clientY - rect.top) / rect.height) * 2 - 1;
      pointerRef.current.targetX = Math.max(-1, Math.min(1, nx));
      pointerRef.current.targetY = Math.max(-1, Math.min(1, ny));
    };

    const onPointerEnter = () => {
      hoverRef.current = true;
    };
    const onPointerLeave = () => {
      hoverRef.current = false;
      pointerRef.current.targetX = 0;
      pointerRef.current.targetY = 0;
    };

    window.addEventListener('resize', onResize);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerenter', onPointerEnter);
    canvas.addEventListener('pointerleave', onPointerLeave);

    return () => {
      running = false;
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', onResize);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerenter', onPointerEnter);
      canvas.removeEventListener('pointerleave', onPointerLeave);
    };
  }, [reducedMotion]);

  return (
    <div className="topology-stage" aria-hidden="true">
      <canvas ref={canvasRef} className="topology-canvas" />
      <div className="topology-legend">
        <span>
          <em>$</em> fiat intent
        </span>
        <span>
          <em>₿</em> Bitcoin settlement
        </span>
        <span>99.5% / 0.5% split</span>
      </div>
    </div>
  );
}
