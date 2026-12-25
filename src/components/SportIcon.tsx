import type { OtherSport } from "../lib/multi-sport-types";

type Sport = OtherSport | "football";
const OVAL = "M4.5 19.5c-2-7 5-16 15-15 1 10-8 17-15 15z";
const ICONS: Record<Sport, { round?: true; d: string[] }> = {
  football: { round: true, d: ["M12 7.5l4.3 3.1-1.6 5h-5.4l-1.6-5z", "M12 7.5V3.2M16.3 10.6l4.2-1.3M14.7 15.6l2.6 3.6M9.3 15.6l-2.6 3.6M7.7 10.6L3.5 9.3"] },
  basketball: { round: true, d: ["M3 12h18M12 3v18", "M5.6 5.6c3.6 3.6 3.6 9.2 0 12.8M18.4 5.6c-3.6 3.6-3.6 9.2 0 12.8"] },
  tennis: { round: true, d: ["M6.6 4.8c3.4 4 3.4 10.4 0 14.4M17.4 4.8c-3.4 4-3.4 10.4 0 14.4"] },
  baseball: { round: true, d: ["M7 4.6c2.4 4.6 2.4 10.2 0 14.8M17 4.6c-2.4 4.6-2.4 10.2 0 14.8", "M7.4 8.6l2.4-.8M7.8 12h2.4M7.4 15.4l2.4.8M16.6 8.6l-2.4-.8M16.2 12h-2.4M16.6 15.4l-2.4.8"] },
  volleyball: { round: true, d: ["M12 12c-.4-3.6 1-6.800 3.900-8.100M12 12c3.300 1.500 6.700 1.100 9-.900M12 12c-3 2.100-4.300 5.400-3.400 8.300", "M7.200 4.500c-.800 3.600.8 7 4 9.200M20 16.200c-3.200 1.300-6.600.5-9-2M4 16.200c2.300-1.100 3.900-2.700 4.900-5"] },
  hockey: { d: ["M3.500 9c0 4 17 4 17 0M3.500 9v6c0 4 17 4 17 0V9c0-4-17-4-17 0z"] },
  "american-football": { d: [OVAL, "M9 15l6-6M10.500 11.500l2 2M12.500 9.500l2 2"] },
  rugby: { d: [OVAL, "M4.700 13.500c2.200.6 5.200 3.600 5.800 5.800M13.500 4.700c.6 2.200 3.600 5.200 5.800 5.800"] },
  "australian-football": { d: ["M12 3c6 4.500 6 13.500 0 18-6-4.500-6-13.500 0-18z", "M12 8.500v7M10.500 10h3M10.500 12h3M10.500 14h3"] },
  handball: { d: ["M4 20V5h16v15", "M4 9.500h16M4 14h16M9.300 5v13M14.700 5v13"] },
  futsal: { d: ["M12 3.500a6.500 6.500 0 100 13 6.500 6.500 0 000-13z", "M12 7l2.900 2.100-1.100 3.400h-3.600L9.100 9.100z", "M4 20.500h16"] },
  mma: { d: ["M8 20v-3.500L5.500 13V8.800a3.300 3.300 0 013.300-3.300h5.400a4.300 4.300 0 014.300 4.300V13L16.500 16.500V20z", "M8 16.500h8.500M5.800 10.500h5.700"] },
  lacrosse: { d: ["M4 20.500l8.300-8.300", "M12.300 12.200c-2.300-3.700.5-8.700 4.500-8.700 3.600 0 4.700 4.600 2.200 7.200-1.800 1.900-4.500 2.600-6.700 1.500z", "M13.800 7l5.500 3.200M16.800 3.800l-1.300 8"] },
  cs2: { d: ["M12 5a7 7 0 100 14 7 7 0 000-14z", "M12 2.500v5M12 16.500v5M2.500 12h5M16.500 12h5"] },
};

export default function SportIcon({ sport, size = 17, className }: { sport: Sport; size?: number; className?: string }) {
  const { round, d } = ICONS[sport];
  return (
    <svg className={className} viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {round && <circle cx="12" cy="12" r="9" />}
      {d.map((path) => <path key={path} d={path} />)}
    </svg>
  );
}
