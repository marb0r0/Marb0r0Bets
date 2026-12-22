/** Traduz para português os lances que a ESPN publica em inglês. Texto desconhecido fica como está. */

const clean = (value: string) => value.trim().replace(/\.$/, "");

export function timelineTextPt(text: string): string {
  const raw = text.trim();

  const goal = /^(Own Goal by .+?|Goal!)\s*(.*)$/i.exec(raw);
  if (goal) {
    const own = /^Own Goal by (.+?),\s*(.+?)\.\s*(.+?)\.?$/i.exec(raw);
    if (own) return `Autogolo de ${own[1]} (${own[2]}). ${own[3]}.`;
    const regular = /^Goal!\s*(.+?\d+,\s*.+?\d+)\.\s*(.+?\))/i.exec(raw);
    if (regular) {
      const assist = /Assisted by (.+?)(?:\s+with\b|\s+following\b|\s+after\b|\.|$)/i.exec(raw);
      const penalty = /converts the penalty/i.test(raw) ? " de penálti" : "";
      return `Golo${penalty}! ${regular[1]}. ${regular[2]}.${assist ? ` Assistência de ${assist[1]}.` : ""}`;
    }
  }

  const short = /^(.+?\)) (Own Goal|Penalty|Goal)(?: - (Header|Volley|Free-?kick|Scored))? at \d/i.exec(raw);
  if (short) {
    const kind = short[2].toLowerCase();
    const how = short[3]?.toLowerCase() ?? "";
    return `${kind === "own goal" ? "Autogolo" : "Golo"} de ${kind === "penalty" ? "penálti de " : how.startsWith("free") ? "livre de " : how === "header" ? "cabeça de " : ""}${short[1]}.`;
  }

  const substitution = /^Substitution,\s*(.+?)\.\s*(.+?) replaces (.+?)(?: because of an injury)?\.?$/i.exec(raw);
  if (substitution) {
    return `Substituição (${substitution[1]}): entra ${substitution[2]}, sai ${substitution[3]}.`;
  }

  const secondYellow = /^(.+?\)) is shown the red card.*second yellow/i.exec(raw) ?? /^Second yellow card to (.+?\))/i.exec(raw);
  if (secondYellow) return `Segundo amarelo e vermelho para ${secondYellow[1]}.`;
  const card = /^(.+?\)) (?:is shown the (yellow|red) card|(Yellow|Red) Card\b)/i.exec(raw);
  if (card) {
    return `Cartão ${(card[2] ?? card[3]).toLowerCase() === "red" ? "vermelho" : "amarelo"} para ${card[1]}.`;
  }

  const missed = /^Penalty (missed|saved)!?\s*(.+?\))/i.exec(raw);
  if (missed) return `Penálti ${missed[1].toLowerCase() === "saved" ? "defendido" : "falhado"}: ${missed[2]}.`;

  const period = /^(First|Second) Half (begins|ends)/i.exec(raw);
  if (period) {
    return `${period[2].toLowerCase() === "begins" ? "Início" : "Fim"} da ${period[1].toLowerCase() === "first" ? "1.ª" : "2.ª"} parte.`;
  }
  if (/^Kick-?off$/i.test(clean(raw))) return "Início do jogo.";
  if (/^Half-?time$/i.test(clean(raw))) return "Intervalo.";
  if (/^(Full-?time|Match ends\b.*)$/i.test(clean(raw))) return "Fim do jogo.";
  return raw;
}

const plain = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Lance pronto a mostrar; só acrescenta a equipa quando o texto ainda não a refere. */
export function timelineLinePt(text: string, team: string | null): string {
  const line = timelineTextPt(text);
  if (!team) return line;
  const core = plain(team).replace(/\b(fc|cf|sc|afc|cd|ac|club|clube)\b/g, "").trim();
  return core && plain(line).includes(core) ? line : `${line} (${team})`;
}
