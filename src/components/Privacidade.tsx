import Folha from "./Folha";

const PARTS: Array<[string, string[]]> = [
  ["O que guardamos", ["Da tua conta: username, nome e email. Da palavra-passe fica só um resumo cifrado, que não dá para ler.", "De cada entrada: a data, o navegador, o sistema e o país. Não guardamos o endereço de internet.", "Se ligares os alertas, a morada técnica do teu aparelho para os receber.", "O que escreveres ao administrador em Dúvidas, e as últimas perguntas que fizeste antes ao assistente. Só tu e ele veem.", "As perguntas a que o assistente não soube responder, durante 60 dias e sem dizer de quem são. Servem para o administrador o ensinar."]],
  ["O que não guardamos", ["A tua idade: serve só para confirmar que tens 18 anos.", "As tuas apostas e a tua banca: ficam neste aparelho. Só saem dele, cifradas com um código que só tu tens, se ligares a cópia em Preferências.", "O resto da conversa com o assistente: apaga-se quando fechas a app."]],
  ["Para que serve", ["Para entrares, recuperares a palavra-passe e proteger a app. Não vendemos dados nem te enviamos publicidade por email."]],
  ["Quem nos ajuda", ["A Vercel aloja a app, a Neon guarda a base de dados e o Brevo envia os emails. Os emblemas e alguns resultados vêm diretamente dos sites desportivos, como a ESPN.", "O assistente responde dentro da app. Se o administrador ligar a ajuda de IA, as perguntas a que ele não sabe responder seguem para a Groq, nos Estados Unidos, sem o teu nome nem o teu email. Não escrevas lá dados pessoais."]],
  ["Durante quanto tempo", ["A conta fica até a apagares. O registo de entradas apaga-se ao fim de 90 dias e um pedido de conta por confirmar ao fim de 15 minutos. As conversas com o administrador apagam-se ao fim de 180 dias, quando as apagares ou quando apagares a conta."]],
  ["Os teus direitos", ["Podes ver e mudar os teus dados, ou apagar a conta, em Preferências, A minha conta. Se ainda não consegues entrar, fala com quem gere a app. Também podes apresentar queixa à CNPD, em cnpd.pt."]],
];
export default function Privacidade({ onClose }: { onClose: () => void }) {
  return <Folha id="privacidade-titulo" title="Privacidade" parts={PARTS} onClose={onClose} />;
}
