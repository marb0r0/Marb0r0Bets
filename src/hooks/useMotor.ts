import { useEffect, useState } from "react";

type Motor = typeof import("../lib/motor");
let loaded: Motor | null = null;

/** O motor dos agentes, ou `null` enquanto não for preciso ou ainda estiver a chegar. */
export function useMotor(need: boolean): Motor | null {
  const [motor, setMotor] = useState<Motor | null>(loaded);
  useEffect(() => {
    if (!need || motor) return;
    let active = true;
    // Sem rede fica o resumo simples; a próxima abertura volta a tentar.
    void import("../lib/motor").then((value) => { loaded = value; if (active) setMotor(value); }, () => undefined);
    return () => { active = false; };
  }, [need, motor]);
  return motor;
}
