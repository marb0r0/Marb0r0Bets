import Janela from "./Janela";

/** Um texto comprido numa janela: os termos e a privacidade. */
export default function Folha({ id, title, note, parts, onClose }: { id: string; title: string; note?: string; parts: ReadonlyArray<readonly [title: string, lines: readonly string[]]>; onClose: () => void }) {
  return (
    <Janela open titleId={id} onClose={onClose}>
      <div className="folha"><h2 id={id}>{title}</h2>{note && <p className="entrada-dica">{note}</p>}{parts.map(([name, lines]) => <section key={name}><h3>{name}</h3>{lines.map((l) => <p key={l}>{l}</p>)}</section>)}</div>
    </Janela>
  );
}
