export type LeagueQualityTier = "A" | "B" | "C" | "quarentena";

export type LeagueStudyProfile = {
  leagueId: string;
  matches: number;
  avgGoals: number;
  homeAdvGoals: number;
  drawRate: number;
  tier: LeagueQualityTier;
  latestKickoff: string | null;
};
