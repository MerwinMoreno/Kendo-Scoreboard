import {
  courtLetter,
  poolStandings,
  type AdminMatchDto,
  type CourtInfo,
  type DivisionDto,
  type TeamDto,
} from '@kendo/shared';
import { useState } from 'react';
import { api } from './api.js';
import { Badge, Button, ErrorText, Field, inputClass, useAction } from './ui.js';

export function PoolTable({
  name,
  teams,
  matches,
}: {
  name: string;
  teams: TeamDto[];
  matches: AdminMatchDto[];
}) {
  const ids = new Set(matches.flatMap((m) => [m.red?.teamId, m.white?.teamId]));
  const rows = poolStandings(
    teams.filter((t) => ids.has(t.id)),
    matches,
  );
  const done = matches.filter((m) => m.status === 'completed').length;
  return (
    <div>
      <p className="mb-1 flex items-center gap-2 font-semibold">
        {name}
        <span className="text-sm font-normal text-neutral-400">
          {done} of {matches.length} matches played
        </span>
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-neutral-400">
            <tr>
              <th className="py-1 pr-3">#</th>
              <th className="pr-3">Team</th>
              <th className="pr-3" title="Played">
                P
              </th>
              <th className="pr-3" title="Won">
                W
              </th>
              <th className="pr-3" title="Hikiwake">
                D
              </th>
              <th className="pr-3" title="Lost">
                L
              </th>
              <th className="pr-3">Pts</th>
              <th className="pr-3">Bout wins</th>
              <th className="pr-3">Ippon</th>
            </tr>
          </thead>
          <tbody className="tabular divide-y divide-neutral-800">
            {rows.map((r) => (
              <tr key={r.teamId}>
                <td className="py-1.5 pr-3">{r.rank}</td>
                <td className="flex flex-wrap items-center gap-2 pr-3 font-semibold">
                  {r.name}
                  {r.level && r.played > 0 && (
                    <Badge tone="amber">Level: daihyosen or decision</Badge>
                  )}
                </td>
                <td className="pr-3">{r.played}</td>
                <td className="pr-3">{r.wins}</td>
                <td className="pr-3">{r.draws}</td>
                <td className="pr-3">{r.losses}</td>
                <td className="pr-3 font-semibold">{r.points}</td>
                <td className="pr-3">{r.boutWins}</td>
                <td className="pr-3">{r.ippon}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function CreatePool({
  division,
  teams,
  courts,
  nextName,
}: {
  division: DivisionDto;
  teams: TeamDto[];
  courts: CourtInfo[];
  nextName: string;
}) {
  const [name, setName] = useState(nextName);
  const [picked, setPicked] = useState<number[]>([]);
  const [courtId, setCourtId] = useState<number | null>(null);
  const action = useAction();
  const n = picked.length;
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-neutral-800 p-4">
      <Field label="Pool name">
        <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 text-sm text-neutral-400">Teams (3 to 8)</legend>
        {teams.map((t) => (
          <label key={t.id} className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={picked.includes(t.id)}
              onChange={(e) =>
                setPicked((p) => (e.target.checked ? [...p, t.id] : p.filter((x) => x !== t.id)))
              }
            />
            {t.name}
          </label>
        ))}
      </fieldset>
      <Field label="Court">
        <select
          className={inputClass}
          value={courtId ?? ''}
          onChange={(e) => setCourtId(e.target.value ? Number(e.target.value) : null)}
        >
          <option value="">Not assigned yet</option>
          {courts.map((c) => (
            <option key={c.id} value={c.id}>
              Court {courtLetter(c.number)}
              {c.name ? ` · ${c.name}` : ''}
            </option>
          ))}
        </select>
      </Field>
      <ErrorText error={action.error} />
      <Button
        tone="primary"
        disabled={action.pending || n < 3 || !name.trim()}
        onClick={async () => {
          const ok = await action.run(() =>
            api('POST', '/api/pools', { divisionId: division.id, name, teamIds: picked, courtId }),
          );
          if (ok) setPicked([]);
        }}
      >
        {n >= 3 ? `Create ${(n * (n - 1)) / 2} matches` : 'Choose at least 3 teams'}
      </Button>
    </div>
  );
}
