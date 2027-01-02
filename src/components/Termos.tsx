import Folha from "./Folha";

const PARTS: Array<[string, string[]]> = [
  ["O que é a app", ["O Marb0r0Bets mostra estimativas e estatísticas de jogos. Não é uma casa de apostas: aqui não se aposta nem se deposita dinheiro."]],
  ["Não há garantias", ["As percentagens são estimativas e podem falhar. Acertar muito no passado não garante o futuro, e não prometemos lucro.", "Nada aqui é conselho financeiro. Quem decide apostar, e quanto, és tu. Só apostes o que podes perder."]],
  ["Quem pode usar", ["Só maiores de 18 anos. Aposta apenas em casas com licença no país onde estás. Em Portugal, a lista está em srij.turismodeportugal.pt."]],
  ["A tua conta", ["A conta é só tua: não partilhes a palavra-passe. Usa um email teu e verdadeiro.", "As contas novas podem precisar de aprovação. Quem gere a app pode recusar ou desligar uma conta que ponha a app ou outras pessoas em risco."]],
  ["O que não podes fazer", ["Tentar entrar em contas de outros, sobrecarregar a app, copiar os dados de forma automática ou vender os prognósticos como se fossem teus."]],
  ["Publicidade", ["A app pode mostrar publicidade a casas de apostas, sempre identificada. Quem gere a app pode receber uma recompensa quando alguém se regista por ela. As condições das ofertas são as de cada casa."]],
  ["Odds, resultados e falhas", ["Os dados vêm de sites desportivos e podem chegar tarde ou com erros. Confirma sempre a odd e o jogo na casa de apostas.", "A app é grátis e pode parar ou mudar sem aviso. Nada nestes termos te tira os direitos que a lei te dá."]],
  ["Mudanças e lei", ["Se os termos mudarem, a versão nova aparece aqui com a data. Aplica-se a lei portuguesa."]],
  ["Ajuda", ["Se o jogo deixou de ser divertido, liga grátis para a Linha Vida, 1414. Em Preferências podes pôr um limite de perda ou fazer uma pausa."]],
];
export default function Termos({ onClose }: { onClose: () => void }) {
  return <Folha id="termos-titulo" title="Termos de utilização" note="Em vigor desde 2 de janeiro de 2027." parts={PARTS} onClose={onClose} />;
}
