import { cn } from "@/lib/utils";

const PETALS = [0, 72, 144, 216, 288];
const STAR = "M0,-30 C4,-6 6,-4 30,0 C6,4 4,6 0,30 C-4,6 -6,4 -30,0 C-6,-4 -4,-6 0,-30Z";

function Petals({ petal }: { petal: string }) {
  return (
    <>
      {PETALS.map((r) => <ellipse key={r} cy="-5.5" rx="4" ry="5.5" transform={`rotate(${r})`} className={petal} />)}
      <circle r="3" className="fill-sparkle" />
    </>
  );
}

export function Blossom({ className, petal = "fill-petal-pink", delay = 0 }: { className?: string; petal?: string; delay?: number }) {
  return (
    <svg data-ornament viewBox="-12 -12 24 24" aria-hidden="true" className={cn("motion-safe:animate-sway", className)} style={{ animationDelay: `${delay}s` }}>
      <Petals petal={petal} />
    </svg>
  );
}

export function Sparkle({ className, delay = 0 }: { className?: string; delay?: number }) {
  return (
    <svg data-ornament viewBox="-30 -30 60 60" aria-hidden="true" className={cn("motion-safe:animate-twinkle", className)} style={{ animationDelay: `${delay}s` }}>
      <path d={STAR} className="fill-sparkle" />
    </svg>
  );
}

export function Garland({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" className={cn("inline-flex items-end gap-0.5", className)}>
      <Blossom className="size-5" petal="fill-petal-pink" />
      <Blossom className="size-3.5" petal="fill-petal-lilac" delay={-2} />
      <Sparkle className="mb-3 size-2.5" delay={-1} />
    </span>
  );
}

function Bloom({ x, y, s, petal, delay }: { x: number; y: number; s: number; petal: string; delay: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <g data-ornament className="origin-center transform-fill motion-safe:animate-sway" style={{ animationDelay: `${delay}s` }}>
        <Petals petal={petal} />
      </g>
    </g>
  );
}

function Twinkle({ x, y, s, delay }: { x: number; y: number; s: number; delay: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path data-ornament d={STAR} className="origin-center transform-fill fill-sparkle motion-safe:animate-twinkle" style={{ animationDelay: `${delay}s` }} />
    </g>
  );
}

export function Garden({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 200 96" aria-hidden="true" className={className}>
      <g className="stroke-leaf" strokeWidth="2.5" strokeLinecap="round" fill="none">
        <path d="M32 96 C32 82 29 66 32 52" />
        <path d="M80 96 C80 76 83 56 80 38" />
        <path d="M121 96 C121 82 118 68 121 56" />
        <path d="M168 96 C168 78 171 60 168 44" />
      </g>
      <g className="fill-leaf">
        <ellipse cx="24" cy="76" rx="8" ry="3.5" transform="rotate(-30 24 76)" />
        <ellipse cx="89" cy="70" rx="9" ry="3.5" transform="rotate(30 89 70)" />
        <ellipse cx="112" cy="82" rx="8" ry="3.5" transform="rotate(-25 112 82)" />
        <ellipse cx="177" cy="72" rx="9" ry="3.5" transform="rotate(28 177 72)" />
      </g>
      <Bloom x={32} y={50} s={1.2} petal="fill-petal-pink" delay={0} />
      <Bloom x={80} y={36} s={1.5} petal="fill-petal-rose" delay={-1} />
      <Bloom x={121} y={54} s={1.1} petal="fill-petal-lilac" delay={-2} />
      <Bloom x={168} y={42} s={1.35} petal="fill-petal-orchid" delay={-3} />
      <Twinkle x={56} y={18} s={0.25} delay={0} />
      <Twinkle x={146} y={14} s={0.3} delay={-1.2} />
      <Twinkle x={190} y={74} s={0.2} delay={-0.6} />
      <Twinkle x={10} y={30} s={0.2} delay={-1.8} />
    </svg>
  );
}
