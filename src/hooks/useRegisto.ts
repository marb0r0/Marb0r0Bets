import { useSyncExternalStore } from "react";
import { readRegistry, subscribeRegistry, type Registry } from "../lib/registo-vivo";

/** As escolhas gravadas e como estão neste minuto. */
export const useRegisto = (): Registry => useSyncExternalStore(subscribeRegistry, readRegistry, readRegistry);
