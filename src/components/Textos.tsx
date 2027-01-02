import { useState } from "react";
import { createPortal } from "react-dom";
import Privacidade from "./Privacidade";
import Termos from "./Termos";

/** Os dois links, Termos e Privacidade. A janela abre fora do parágrafo onde eles estão, para não herdar o aspeto dele. */
export default function Textos() {
  const [open, setOpen] = useState<"" | "termos" | "privacidade">("");
  return (
    <>
      <button type="button" className="link-btn" onClick={() => setOpen("termos")}>Termos</button> e <button type="button" className="link-btn" onClick={() => setOpen("privacidade")}>Privacidade</button>
      {open === "termos" && createPortal(<Termos onClose={() => setOpen("")} />, document.body)}
      {open === "privacidade" && createPortal(<Privacidade onClose={() => setOpen("")} />, document.body)}
    </>
  );
}
