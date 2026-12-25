/**
 * Provider-neutral contracts for the Sports Intelligence data layer.
 * These types are additive; existing ESPN/SportsAPI/GGScore payloads remain unchanged.
 */

export const SUPPORTED_SPORTS = [
  "football",
  "basketball",
  "tennis",
  "handball",
  "futsal",
  "cs2",
  "hockey",
  "other",
] as const;

export type SupportedSport = (typeof SUPPORTED_SPORTS)[number];
export type EventStatus =
  | "scheduled"
  | "live"
  | "finished"
  | "postponed"
  | "cancelled"
  | "unknown";

export type ParticipantType = "team" | "athlete";

export interface ProviderReference {
  provider: string;
  providerEntityId: string;
}

export interface CanonicalParticipant {
  participantId: string;
  sport: SupportedSport;
  participantType: ParticipantType;
  canonicalName: string;
  countryCode?: string | null;
  source?: ProviderReference;
}

export interface CanonicalCompetition {
  competitionId: string;
  sport: SupportedSport;
  canonicalName: string;
  countryCode?: string | null;
  season?: string | null;
  source?: ProviderReference;
}

export interface CanonicalEventParticipant {
  participantId: string;
  role: string;
  position?: number | null;
}

export interface CanonicalSportsEvent {
  eventId: string;
  sport: SupportedSport;
  competitionId?: string | null;
  scheduledAt: string;
  status: EventStatus;
  venue?: string | null;
  season?: string | null;
  participants: CanonicalEventParticipant[];
  sources: ProviderReference[];
  metadata?: Record<string, unknown>;
}

export interface ProviderObservation<TPayload = unknown> {
  observationId: string;
  provider: string;
  entityType: "event" | "participant" | "competition" | "odds";
  providerEntityId: string;
  observedAt: string;
  payload: TPayload;
  payloadSha256?: string | null;
}

export interface EventSnapshot<TPayload = unknown> {
  snapshotId: string;
  eventId: string;
  provider: string;
  capturedAt: string;
  payload: TPayload;
  payloadSha256?: string | null;
}

export interface OddsSnapshot {
  oddsSnapshotId: string;
  eventId: string;
  provider: string;
  bookmaker: string;
  marketKey: string;
  selectionKey: string;
  decimalOdds: number;
  capturedAt: string;
  isLive: boolean;
  metadata?: Record<string, unknown>;
}

export type ProviderHealthStatus =
  | "healthy"
  | "degraded"
  | "unavailable"
  | "unconfigured"
  | "unknown";

export interface ProviderHealth {
  provider: string;
  status: ProviderHealthStatus;
  checkedAt: string;
  latencyMs?: number | null;
  consecutiveFailures: number;
  lastSuccessAt?: string | null;
  lastErrorCode?: string | null;
  metadata?: Record<string, unknown>;
}

export type ContractValidation =
  | { ok: true }
  | { ok: false; errors: string[] };

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ISO_INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

function isIsoInstant(value: unknown): value is string {
  return typeof value === "string" && ISO_INSTANT_PATTERN.test(value) && Number.isFinite(Date.parse(value));
}

function nonBlank(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function validateCanonicalSportsEvent(value: unknown): ContractValidation {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, errors: ["event must be an object"] };
  }

  const event = value as Record<string, unknown>;
  const errors: string[] = [];

  if (!isUuid(event.eventId)) errors.push("eventId must be a UUID");
  if (!SUPPORTED_SPORTS.includes(event.sport as SupportedSport)) errors.push("sport is not supported");
  if (!isIsoInstant(event.scheduledAt)) errors.push("scheduledAt must be an ISO-8601 instant with timezone");
  if (!["scheduled", "live", "finished", "postponed", "cancelled", "unknown"].includes(String(event.status))) {
    errors.push("status is invalid");
  }
  if (event.competitionId !== undefined && event.competitionId !== null && !isUuid(event.competitionId)) {
    errors.push("competitionId must be a UUID or null");
  }
  if (!Array.isArray(event.participants)) {
    errors.push("participants must be an array");
  } else {
    for (const [index, item] of event.participants.entries()) {
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        errors.push(`participants[${index}] must be an object`);
        continue;
      }
      const participant = item as Record<string, unknown>;
      if (!isUuid(participant.participantId)) errors.push(`participants[${index}].participantId must be a UUID`);
      if (!nonBlank(participant.role)) errors.push(`participants[${index}].role must not be blank`);
      if (participant.position !== undefined && participant.position !== null &&
        (!Number.isInteger(participant.position) || Number(participant.position) < 0)) {
        errors.push(`participants[${index}].position must be a non-negative integer or null`);
      }
    }
  }
  if (!Array.isArray(event.sources) || event.sources.some((source) => {
    if (!source || typeof source !== "object" || Array.isArray(source)) return true;
    const ref = source as Record<string, unknown>;
    return !nonBlank(ref.provider) || !nonBlank(ref.providerEntityId);
  })) {
    errors.push("sources must be an array of valid provider references");
  }
  if (event.metadata !== undefined && (!event.metadata || typeof event.metadata !== "object" || Array.isArray(event.metadata))) {
    errors.push("metadata must be an object");
  }

  return errors.length ? { ok: false, errors } : { ok: true };
}

export function validateOddsSnapshot(value: unknown): ContractValidation {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, errors: ["odds snapshot must be an object"] };
  }
  const odds = value as Record<string, unknown>;
  const errors: string[] = [];
  for (const key of ["oddsSnapshotId", "eventId"]) {
    if (!isUuid(odds[key])) errors.push(`${key} must be a UUID`);
  }
  for (const key of ["provider", "bookmaker", "marketKey", "selectionKey"]) {
    if (!nonBlank(odds[key])) errors.push(`${key} must not be blank`);
  }
  if (typeof odds.decimalOdds !== "number" || !Number.isFinite(odds.decimalOdds) || odds.decimalOdds <= 1) {
    errors.push("decimalOdds must be a finite number greater than 1");
  }
  if (!isIsoInstant(odds.capturedAt)) errors.push("capturedAt must be an ISO-8601 instant with timezone");
  if (typeof odds.isLive !== "boolean") errors.push("isLive must be boolean");
  return errors.length ? { ok: false, errors } : { ok: true };
}
