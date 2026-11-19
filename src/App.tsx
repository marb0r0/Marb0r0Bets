import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  BrainCircuit,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Database,
  LayoutDashboard,
  Menu,
  RefreshCw,
  Search,
  Target,
  Ticket,
  Trophy,
  Wallet,
  X,
} from "lucide-react";
import {
  applyHistoricalStrengthToMatch,
  buildValueRows,
  collectCompletedMatchesForLedger,
  loadBoard,
  loadMatchDetails,
  refreshLiveMatches,
  type Board,
  type MatchDetail,
  type MatchView,
} from "./lib/football";
import {
  isValidForecastDistribution,
  resolveForecastOutcome,
  resolveMarketOutcomes,
} from "./lib/calibration";
import { loadHistoricalResults, mergeHistoricalResults } from "./lib/historical-ledger";
import { bootstrapActiveLeaguesHistory } from "./lib/historical-sync";
import {
  loadMatchAgentContext,
  runAgentsForBoard,
  type MatchAgentContext,
} from "./lib/agent-engine";
import { collectLineAlerts } from "./lib/line-alerts";
import appLogo from "./assets/images/marborobets_logo_1795014388377.jpg";
import BetPerformance from "./components/BetPerformance";
import { BetSlipDrawer, BetSlipPanel } from "./components/BetSlipPanel";
import DecisionScanner from "./components/DecisionScanner";
import IntelligenceHub from "./components/IntelligenceHub";
import MatchCenter from "./components/MatchCenter";
import OverviewPage from "./components/OverviewPage";
import SimulatorPanel from "./components/SimulatorPanel";
import SportsHub from "./components/SportsHub";
import TeamHub from "./components/TeamHub";
import type { ForecastRecord, Page, SlipPick } from "./types";

// NOTE: Full App body restored from commit 84f7f07 + consensus wiring.
// Temporary minimal bootstrap if full upload fails — replaced immediately.
export { default } from "./App.full";
