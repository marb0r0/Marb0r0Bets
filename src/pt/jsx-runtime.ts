/** Runtime de JSX que passa por `pt` todo o texto escrito no ecrã. Ver `texto.ts`. */
import { Fragment, jsx as reactJsx, jsxs as reactJsxs } from "react/jsx-runtime";
import type { ElementType, Key } from "react";
import { pt } from "./texto.ts";

type Props = Record<string, unknown>;
const ATTRIBUTES = ["aria-label", "title", "placeholder", "alt", "label"] as const;
/** O que o utilizador escreve e o código não se traduzem. */
const RAW = new Set(["textarea", "script", "style", "code", "pre"]);

const child = (value: unknown): unknown =>
  typeof value === "string" ? pt(value) : typeof value === "number" && !Number.isInteger(value) ? pt(String(value)) : value;

export function translateProps(type: unknown, props: Props): Props {
  if ((typeof type !== "string" && type !== Fragment) || RAW.has(type as string) || props.translate === "no") return props;
  let next: Props | null = null;
  const set = (key: string, value: unknown) => {
    if (value !== props[key]) (next ??= { ...props })[key] = value;
  };
  const { children } = props;
  if (Array.isArray(children)) {
    const translated = children.map(child);
    if (translated.some((value, index) => value !== children[index])) set("children", translated);
  } else if (children !== undefined) set("children", child(children));
  if (typeof type === "string") {
    for (const name of ATTRIBUTES) if (typeof props[name] === "string") set(name, pt(props[name] as string));
  }
  return next ?? props;
}

export { Fragment };
export const jsx = (type: ElementType, props: Props, key?: Key) => reactJsx(type, translateProps(type, props), key);
export const jsxs = (type: ElementType, props: Props, key?: Key) => reactJsxs(type, translateProps(type, props), key);
