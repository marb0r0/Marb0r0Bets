import { useState, type KeyboardEvent } from "react";
import { Eye, EyeOff } from "lucide-react";
import ForcaSenha from "./ForcaSenha";

/** Palavra-passe com botão para a ver e aviso de maiúsculas ligadas. Numa palavra-passe nova mostra também se é forte. */
export default function CampoSenha({ id, value, onChange, fresh, pessoal, invalid, describedBy }: { id: string; value: string; onChange: (value: string) => void; /** É uma palavra-passe a criar, e não a de sempre. */ fresh?: boolean; /** Username, nome e email: não podem estar na palavra-passe. */ pessoal?: ReadonlyArray<string | undefined>; invalid?: boolean; describedBy?: string }) {
  const [shown, setShown] = useState(false), [caps, setCaps] = useState(false);
  const watchCaps = (event: KeyboardEvent) => setCaps(event.getModifierState?.("CapsLock") ?? false);
  return (
    <>
      <div className="entrada-campo">
        <input id={id} name="password" type={shown ? "text" : "password"} autoComplete={fresh ? "new-password" : "current-password"} autoCapitalize="none" spellCheck={false} value={value} onChange={(e) => onChange(e.target.value)} onKeyUp={watchCaps} onBlur={() => setCaps(false)} required maxLength={256} aria-invalid={invalid} aria-describedby={[describedBy, fresh && `${id}-forca`].filter(Boolean).join(" ") || undefined} />
        <button type="button" aria-label={shown ? "Esconder a palavra-passe" : "Mostrar a palavra-passe"} aria-pressed={shown} onClick={() => setShown(!shown)}>{shown ? <EyeOff size={20} /> : <Eye size={20} />}</button>
      </div>
      {fresh && <ForcaSenha id={`${id}-forca`} value={value} pessoal={pessoal} />}
      {caps && <p className="entrada-dica" role="status">As maiúsculas estão ligadas.</p>}
    </>
  );
}
