/** Pedidos das contas: criar, recuperar a palavra-passe e mudar os próprios dados. Cada erro diz o que fazer. */
export type Field = "username" | "nome" | "idade" | "email" | "password";
const ERRORS: Record<string, [Field | null, string]> = {
  invalid_username: ["username", "Usa 3 a 20 letras ou números, sem espaços."],
  name_taken: ["username", "Esse username já está a ser usado. Escolhe outro."],
  invalid_person: ["nome", "Escreve o teu nome só com letras."],
  invalid_age: ["idade", "Escreve a tua idade em anos."],
  under_age: ["idade", "A app é só para maiores de 18 anos."],
  invalid_email: ["email", "Esse email não está completo. Confirma se não falta nada."],
  weak_password: ["password", "Essa palavra-passe é fraca. Faz uma mais comprida, sem o teu nome, username ou email."],
  wrong_password: [null, "A palavra-passe atual não está certa."],
  email_unavailable: [null, "O email não seguiu. Confirma o endereço e tenta outra vez daqui a pouco."],
  signup_closed: [null, "Agora não é possível. Tenta mais tarde."],
  users_closed: [null, "A entrada está fechada por agora. Tenta mais tarde."],
  too_many_accounts: [null, "A app está cheia por agora. Tenta mais tarde."],
  invalid_code: [null, "Esse código não está certo. Confirma o último email que recebeste."],
  too_many_tries: [null, "Erraste 5 vezes. Pede um código novo."],
  too_many_codes: [null, "Já pediste vários códigos. Volta atrás e começa de novo."],
  signup_expired: [null, "O código passou do prazo. Volta atrás e pede outro."],
  email_taken: [null, "Este email já tem conta. Fecha esta janela e entra com ele."],
  account_off: [null, "A tua conta está desligada. Fala com quem gere a app."],
};
export type Done = { ok: true; data: Record<string, unknown> } | { ok: false; erro: string; campo: Field | null; texto: string; /** Segundos até poder repetir. */ espera: number };
export async function postConta(step: string, body: object): Promise<Done> {
  try {
    const response = await fetch(`/api/auth/${step}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (response.ok) return { ok: true, data };
    const espera = Number(data.retryAfter) || 0, erro = String(data.error ?? ""), [campo, texto] = ERRORS[erro] ?? [null, response.status === 429 ? `Demasiados pedidos. Tenta outra vez daqui a ${Math.max(1, Math.ceil(espera / 60))} min.` : "A app não está a responder. Tenta outra vez daqui a pouco."];
    return { ok: false, erro, campo, texto, espera };
  } catch { return { ok: false, erro: "offline", campo: null, texto: "Sem ligação ao servidor. Confirma a internet e tenta outra vez.", espera: 0 }; }
}
