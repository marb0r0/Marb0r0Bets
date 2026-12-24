import { useCallback, useState } from "react";

const kept = new Map<string, unknown>();
/** Como `useState`, mas a escolha mantém-se ao mudar de página. Perde-se ao fechar a app. */
export function useKept<T>(name: string, initial: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => (kept.has(name) ? (kept.get(name) as T) : initial));
  const change = useCallback((next: T) => { kept.set(name, next); setValue(next); }, [name]);
  return [value, change];
}
