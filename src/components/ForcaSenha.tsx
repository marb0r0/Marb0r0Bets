import { strengthOf } from "../lib/senha-forte";

/** Medidor da palavra-passe nova: quatro barras, o nome do nível e o que falta para ser forte. */
export default function ForcaSenha({ id, value, pessoal }: { id: string; value: string; pessoal?: ReadonlyArray<string | undefined> }) {
  const { nivel, nome, dica } = strengthOf(value, pessoal);
  return (
    <div className="forca" data-nivel={nivel}>
      <span className="forca-barras" aria-hidden="true">{[1, 2, 3, 4].map((n) => <i key={n} className={n <= nivel ? "is-cheia" : undefined} />)}</span>
      <p id={id} className="entrada-dica" role="status">{nivel ? <><b>{nome}.</b> {dica}</> : "Tem de ser forte. Três palavras sem ligação entre si chegam."}</p>
    </div>
  );
}
