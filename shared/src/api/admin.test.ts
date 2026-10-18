import { describe, expect, it } from 'vitest';
import { playerKey } from '../domain/players.js';
import { createMatchSchema, createPlayerSchema, divisionInputSchema } from './admin.js';

describe('playerKey', () => {
  it('ignores case, accents, punctuation and spacing', () => {
    expect(playerKey('José  Cruz', 'Metro Ken')).toBe(playerKey('jose cruz', 'METRO-KEN'));
    expect(playerKey("O'Neil", '')).toBe(playerKey('o neil', ''));
  });

  it('keeps the same name at different dojos distinct', () => {
    expect(playerKey('Ana Reyes', 'Metro Ken')).not.toBe(playerKey('Ana Reyes', 'Cebu Kendo'));
  });
});

describe('admin input schemas', () => {
  it('trims player input and turns blanks into null', () => {
    expect(createPlayerSchema.parse({ name: '  Ana ', rank: ' ', notes: '' })).toEqual({
      name: 'Ana',
      dojo: '',
      rank: null,
      notes: null,
      allowDuplicate: false,
    });
    expect(createPlayerSchema.safeParse({ name: '   ' }).success).toBe(false);
  });

  it('fills division rules defaults', () => {
    const d = divisionInputSchema.parse({ name: 'Men Open', rules: { matchTimeMs: 180_000 } });
    expect(d.rules).toMatchObject({ matchTimeMs: 180_000, pointsToWin: 2, enchoTimeMs: null });
  });

  it('rejects a match against oneself', () => {
    const r = createMatchSchema.safeParse({ divisionId: 1, redPlayerId: 3, whitePlayerId: 3 });
    expect(r.success).toBe(false);
    expect(
      createMatchSchema.parse({ divisionId: 1, redPlayerId: 3, whitePlayerId: 4 }).courtId,
    ).toBeNull();
  });
});
