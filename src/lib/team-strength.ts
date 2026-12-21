export type HistoricalMatchResult = {
  leagueId: string;
  kickoff: string;
  home: string;
  away: string;
  homeGoals: number;
  awayGoals: number;
  homeCorners?: number;
  awayCorners?: number;
  homeYellowCards?: number;
  awayYellowCards?: number;
  homeRedCards?: number;
  awayRedCards?: number;
  homeShotsOnTarget?: number;
  awayShotsOnTarget?: number;
  homeTotalShots?: number;
  awayTotalShots?: number;
};

export type TeamStrengthFixture = {
  leagueId: string;
  kickoff: string;
  home: string;
  away: string;
};

export type HistoricalStrengthEstimate = {
  eligible: boolean;
  reason: string | null;
  leagueMatches: number;
  homeMatches: number;
  awayMatches: number;
  homeAttack: number | null;
  homeDefence: number | null;
  awayAttack: number | null;
  awayDefence: number | null;
  homeXg: number | null;
  awayXg: number | null;
  leagueHomeAvg?: number;
  leagueAwayAvg?: number;
  empiricalRho?: number;
};
