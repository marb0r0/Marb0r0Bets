/** Versão de desenvolvimento do mesmo runtime. */
import type { ElementType, Key } from "react";
import { Fragment, jsx, jsxs } from "./jsx-runtime.ts";

export { Fragment };
export const jsxDEV = (type: ElementType, props: Record<string, unknown>, key: Key | undefined, isStatic: boolean) =>
  (isStatic ? jsxs : jsx)(type, props, key);
