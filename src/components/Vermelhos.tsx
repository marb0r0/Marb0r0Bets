/** Um cartão vermelho por cada expulso, logo a seguir ao nome da equipa. */
export default function Vermelhos({ n }: { n: number | undefined }) {
  if (!n) return null;
  return <span className="vermelhos" role="img" aria-label={n === 1 ? "1 expulso" : `${n} expulsos`} title={n === 1 ? "1 expulso" : `${n} expulsos`}>{Array.from({ length: Math.min(n, 4) }, (_, i) => <i key={i} />)}</span>;
}
