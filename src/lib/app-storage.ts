import { isValidForecastDistribution } from "./calibration.ts";
import type { ForecastRecord, SlipPick } from "../types";

export const FORECAST_KEY = "marb0ro-bets:forecast-ledger:v1";
export const SLIP_KEY = "marb0ro-bets:slip:v1";
export const STAKE_KEY = "marb0ro-bets:stake:v1";

export function readSlip(): SlipPick[] {
  try {
    const raw = localStorage.getItem(SLIP_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter(
          (x): x is SlipPick =>
            Boolean(
              x &&
                typeof x.id === "string" &&
                typeof x.matchId === "string" &&
                typeof x.match === "string" &&
                typeof x.league === "string" &&
                typeof x.market === "string" &&
                typeof x.selection === "string" &&
                typeof x.odds === "number" &&
                Number.isFinite(x.odds) &&
                x.odds > 1
            )
        )
      : [];
  } catch {
    return [];
  }
}

export function readStake(): number {
  try {
    const raw = localStorage.getItem(STAKE_KEY);
    const num = raw ? Number(raw) : 10;
    return Number.isFinite(num) && num > 0 ? num : 10;
  } catch {
    return 10;
  }
}

export function readForecasts(): ForecastRecord[] {
  try {
    const raw = localStorage.getItem(FORECAST_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter(
          (x): x is ForecastRecord =>
            Boolean(
              x &&
                typeof x.id === "string" &&
                typeof x.match === "string" &&
                typeof x.kickoff === "string" &&
                isValidForecastDistribution([x.home, x.draw, x.away]) &&
                (x.result === undefined ||
                  x.result === "home" ||
                  x.result === "draw" ||
                  x.result === "away")
            )
        )
      : [];
  } catch {
    return [];
  }
}

