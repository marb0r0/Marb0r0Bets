const RING = { fill: "none", strokeWidth: 12 } as const;
const length = 2 * Math.PI * 26;

/** Símbolo: o zero do nome, preenchido como uma percentagem, com a bola ao centro. */
export function BrandSymbol({ size = 38 }: { size?: number }) {
  return (
    <svg className="brand-symbol" width={size} height={size} viewBox="0 0 96 96" aria-hidden="true">
      <rect width="96" height="96" rx="22" fill="#1f5a43" />
      <circle cx="48" cy="48" r="26" stroke="#4b8069" {...RING} />
      <circle cx="48" cy="48" r="26" stroke="#fbf8f1" strokeDasharray={`${length * 0.82} ${length}`} transform="rotate(-90 48 48)" {...RING} />
      <circle cx="48" cy="48" r="8" fill="#e0b04c" />
    </svg>
  );
}

function Zero({ share }: { share: number }) {
  const around = 2 * Math.PI * 24;
  return (
    <svg className="brand-zero" viewBox="0 0 62 62" aria-hidden="true">
      <circle className="brand-zero-track" cx="31" cy="31" r="24" fill="none" strokeWidth="13" />
      <circle className="brand-zero-fill" cx="31" cy="31" r="24" fill="none" strokeWidth="13" strokeDasharray={`${around * share} ${around}`} transform="rotate(-90 31 31)" />
    </svg>
  );
}

export function BrandName() {
  return (
    <strong className="brand-name" role="img" aria-label="Marb0r0Bets">
      Marb<Zero share={0.82} />r<Zero share={0.6} /><span>Bets</span>
    </strong>
  );
}
