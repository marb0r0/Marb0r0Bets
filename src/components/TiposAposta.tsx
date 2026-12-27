import { typeName, type TypeState } from "../lib/tipos";

/** O teste de um tipo em pausa, em poucas palavras. */
export const pauseText = ({ pausa }: TypeState): string => (pausa ? `Em pausa. ${pausa.teste.n ? `Em teste: ${pausa.teste.certas} ${pausa.teste.certas === 1 ? "certa" : "certas"} em ${pausa.teste.n}.` : "O teste começou agora."}` : "");

/** Onde se acerta e onde se erra ao vivo, e o que deixou de se enviar até o teste melhorar. */
export default function TiposAposta({ tipos }: { tipos: readonly TypeState[] }) {
  if (!tipos.length) return null;
  return (
    <section>
      <h2>Onde acertamos</h2>
      <ul className="conversa-tipos">
        {tipos.map((t) => (
          <li key={t.tipo} className={t.pausa ? "is-pausa" : undefined}>
            <span>{typeName(t.tipo)}{t.pausa && <small>{pauseText(t)}</small>}</span>
            <strong>{t.total.certas} em {t.total.n}</strong>
          </li>
        ))}
      </ul>
      {tipos.some((t) => t.pausa) && <p className="muted-inline">Um tipo em pausa só volta a ser enviado quando acertar o prometido no teste.</p>}
    </section>
  );
}
