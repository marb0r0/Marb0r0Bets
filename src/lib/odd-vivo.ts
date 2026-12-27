/** A partir de que odd cada pessoa quer as apostas ao vivo. Vale para a conversa, para os avisos do telemóvel e para o bot. */
export const ODD_CHOICES = [0, 1.3, 1.5, 1.75, 2] as const;
export const parseOdd = (raw: unknown): number => { const value = Number(raw); return (ODD_CHOICES as readonly number[]).includes(value) ? value : 0; };
export const oddName = (min: number): string => (min ? `A partir de ${min.toFixed(2).replace(".", ",")}` : "Todas as odds");
type Odd = { odds: number; alta?: true };
/** O que se mostra na conversa. */
export const showsOdd = (min: number, tip: Odd): boolean => tip.odds >= min - 1e-9;
/** O que se envia: quem não escolheu nada recebe as de sempre, sem as de odd mais alta. */
export const sendsOdd = (min: number | undefined, tip: Odd): boolean => (min ? showsOdd(min, tip) : !tip.alta);
