import { z } from 'zod';
import { rulesConfigSchema, type RulesConfig } from '../domain/rules.js';
import type { ResultType, Side } from '../domain/types.js';
import type { MatchProgress } from '../reducer/selectors.js';
import type { CourtInfo, MatchSummary } from '../realtime/protocol.js';

export const MAX_COURTS = 12;

const id = z.number().int().positive();
const name = z.string().trim().min(1, 'Name is required').max(100);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

export const createTournamentSchema = z.object({
  name,
  courtCount: z.number().int().min(1).max(MAX_COURTS).default(4),
});
export type CreateTournament = z.input<typeof createTournamentSchema>;

export const updateTournamentSchema = z.object({
  name: name.optional(),
  courtCount: z.number().int().min(1).max(MAX_COURTS).optional(),
});
export type UpdateTournament = z.input<typeof updateTournamentSchema>;

export const playerInputSchema = z.object({
  name,
  dojo: z.string().trim().max(100).default(''),
  rank: optionalText(20),
  notes: optionalText(500),
});
export type PlayerInput = z.input<typeof playerInputSchema>;

export const createPlayerSchema = playerInputSchema.extend({
  /** Set after the admin has seen the duplicate warning and wants to add anyway. */
  allowDuplicate: z.boolean().default(false),
});
export type CreatePlayer = z.input<typeof createPlayerSchema>;

export const divisionInputSchema = z.object({ name, rules: rulesConfigSchema });
export type DivisionInput = z.input<typeof divisionInputSchema>;

export const createMatchSchema = z
  .object({
    divisionId: id,
    redPlayerId: id,
    whitePlayerId: id,
    courtId: id.nullable().default(null),
  })
  .refine((m) => m.redPlayerId !== m.whitePlayerId, {
    message: 'A player cannot fight themselves',
    path: ['whitePlayerId'],
  });
export type CreateMatch = z.input<typeof createMatchSchema>;

export const queueOrderSchema = z.object({ matchIds: z.array(id).max(1000) });
export type QueueOrder = z.input<typeof queueOrderSchema>;

export const assignCourtSchema = z.object({ courtId: id.nullable() });
export type AssignCourt = z.input<typeof assignCourtSchema>;

export const idParamSchema = z.object({ id: z.coerce.number().int().positive() });

export interface TournamentDto {
  id: number;
  name: string;
  courts: CourtInfo[];
  /** Whether an admin PIN is required for changes. */
  pinRequired: boolean;
}

export interface PlayerDto {
  id: number;
  name: string;
  dojo: string;
  rank: string | null;
  notes: string | null;
  /** Matches the player appears in; players in matches cannot be deleted. */
  matchCount: number;
}

export interface DivisionDto {
  id: number;
  name: string;
  rules: RulesConfig;
  matchCount: number;
}

export interface AdminMatchDto extends MatchSummary {
  divisionId: number | null;
  courtId: number | null;
  courtNumber: number | null;
  queuePosition: number | null;
  winnerSide: Side | null;
  resultType: ResultType | null;
}

export interface CourtBoardDto {
  court: CourtInfo;
  current: { match: MatchSummary; progress: MatchProgress; outcomeText: string | null } | null;
  queue: MatchSummary[];
}

/** Shape of every API error response. */
export interface ApiError {
  ok: false;
  error: { code: string; message: string; existing?: PlayerDto };
}
