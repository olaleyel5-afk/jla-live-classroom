import React, { useEffect } from "react";

function getGreeting() {
  const h = new Date().getHours();
  if (h < 5) return "Hello";
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  if (h < 21) return "Good evening";
  return "Hello";
}

function MiniOrbs({ gold }) {
  const orbs = [
    { left: 8, top: 10, size: 260, dur: 22 },
    { left: 64, top: 16, size: 210, dur: 28 },
    { left: 32, top: 62, size: 230, dur: 25 },
    { left: 78, top: 58, size: 190, dur: 31 },
  ];
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {orbs.map((o, i) => (
        <div
          key={i}
          className="jla-orb"
          style={{
            position: "absolute",
            left: `${o.left}%`,
            top: `${o.top}%`,
            width: o.size,
            height: o.size,
            borderRadius: 9999,
            filter: "blur(2px)",
            background: `radial-gradient(circle, ${gold}55 0%, ${gold}00 72%)`,
            animation: `jlaOrbDrift ${o.dur}s ease-in-out infinite`,
            animationDelay: `${i * 2.5}s`,
          }}
        />
      ))}
    </div>
  );
}

function Monogram({ gold, size = 52 }) {
  return (
    <div style={{ width: size, height: size, margin: "0 auto", animation: "jlaMarkFloat 4.5s ease-in-out infinite" }}>
      <svg viewBox="0 0 100 100" width={size} height={size}>
        <circle cx="50" cy="50" r="46" fill="none" stroke={gold} strokeWidth="1.5" opacity="0.55" />
        <circle cx="50" cy="50" r="38" fill="none" stroke={gold} strokeWidth="1" opacity="0.35" strokeDasharray="4 7" style={{ transformOrigin: "50px 50px", animation: "jlaMarkRing 40s linear infinite" }} />
        <text x="50" y="58" textAnchor="middle" fontFamily="Fraunces, serif" fontWeight="700" fontSize="28" fill={gold}>
          JLA
        </text>
      </svg>
    </div>
  );
}

export function WelcomeScreen({ colors, onDone }) {
  useEffect(() => {
    const t = setTimeout(onDone, 3200);
    return () => clearTimeout(t);
  }, [onDone]);

  return (
    <div
      className="relative min-h-screen flex flex-col items-center justify-center px-6 overflow-hidden text-center"
      style={{ background: `linear-gradient(160deg, ${colors.inkDeep}, ${colors.ink} 60%, #101E45)` }}
    >
      <MiniOrbs gold={colors.gold} />
      <div className="relative z-10 jla-welcome-in">
        <Monogram gold={colors.gold} />
        <div className="mt-6 text-base font-semibold tracking-wide" style={{ color: colors.goldLight, fontFamily: "Inter, sans-serif" }}>
          {getGreeting()}
        </div>
        <h1 className="mt-2 text-3xl md:text-4xl font-semibold leading-tight" style={{ color: colors.cream, fontFamily: "Fraunces, serif" }}>
          You're welcome to
        </h1>
        <h1 className="text-3xl md:text-4xl font-semibold leading-tight" style={{ color: colors.gold, fontFamily: "Fraunces, serif" }}>
          JLA Live Classroom
        </h1>
      </div>
      <button onClick={onDone} className="relative z-10 mt-12 text-sm font-semibold jla-welcome-in" style={{ color: "#AEB9DC", animationDelay: "0.3s" }}>
        Tap to continue →
      </button>

      <style>{`
        @keyframes jlaOrbDrift {
          0% { transform: translate(0,0) scale(1); }
          50% { transform: translate(3%, -4%) scale(1.06); }
          100% { transform: translate(0,0) scale(1); }
        }
        @keyframes jlaMarkFloat {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-5px); }
        }
        @keyframes jlaMarkRing {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes jlaWelcomeIn {
          from { opacity: 0; transform: translateY(8px) scale(0.98); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        .jla-welcome-in { animation: jlaWelcomeIn 0.9s cubic-bezier(0.22,1,0.36,1) both; }
        @media (prefers-reduced-motion: reduce) {
          .jla-orb, .jla-welcome-in { animation: none !important; }
        }
      `}</style>
    </div>
  );
}

export function FarewellScreen({ colors, onDone }) {
  useEffect(() => {
    const t = setTimeout(onDone, 2400);
    return () => clearTimeout(t);
  }, [onDone]);

  return (
    <div
      className="relative min-h-screen flex flex-col items-center justify-center px-6 overflow-hidden text-center"
      style={{ background: `linear-gradient(160deg, ${colors.inkDeep}, ${colors.ink} 60%, #101E45)` }}
    >
      <MiniOrbs gold={colors.gold} />
      <div className="relative z-10 jla-welcome-in">
        <Monogram gold={colors.gold} size={44} />
        <h1 className="mt-5 text-2xl md:text-3xl font-semibold" style={{ color: colors.cream, fontFamily: "Fraunces, serif" }}>
          Thank you.
        </h1>
        <p className="mt-1 text-lg" style={{ color: colors.goldLight, fontFamily: "Fraunces, serif" }}>
          Hope to see you soon.
        </p>
      </div>
      <style>{`
        @keyframes jlaWelcomeIn {
          from { opacity: 0; transform: translateY(8px) scale(0.98); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        .jla-welcome-in { animation: jlaWelcomeIn 0.9s cubic-bezier(0.22,1,0.36,1) both; }
        @keyframes jlaOrbDrift {
          0% { transform: translate(0,0) scale(1); }
          50% { transform: translate(3%, -4%) scale(1.06); }
          100% { transform: translate(0,0) scale(1); }
        }
        @media (prefers-reduced-motion: reduce) {
          .jla-orb, .jla-welcome-in { animation: none !important; }
        }
      `}</style>
    </div>
  );
}
