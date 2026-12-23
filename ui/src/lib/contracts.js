// Mission cards: contracts that are the same to a player become one card, and what a rank may take.

const LIKE = ({ id, minutes, ...rest }) => JSON.stringify(rest);

/** One card per set of contracts that differ only in id and time: `times` = how many, `span` = [shortest, longest] minutes. */
export function merged(missions) {
  const cards = new Map();
  for (const mission of missions) {
    const key = LIKE(mission);
    const card = cards.get(key);
    if (!card) cards.set(key, { ...mission, times: 1, span: mission.minutes ? [mission.minutes, mission.minutes] : null });
    else {
      card.times++;
      if (mission.minutes) card.span = card.span ? [Math.min(card.span[0], mission.minutes), Math.max(card.span[1], mission.minutes)] : [mission.minutes, mission.minutes];
    }
  }
  return [...cards.values()];
}

/** `[30.2, 41]` → `30–41 min`. */
export const spanText = (span) => {
  const [from, to] = span.map(Math.round);
  return `${from === to ? from : `${from}–${to}`} min`;
};

/** The ranks a faction's missions ask for, lowest first: `[{ id, name, rep }]`. */
export function ladder(data, missions, faction) {
  const ids = new Set(missions.filter((mission) => mission.rep.some((rep) => rep.faction.name === faction)).flatMap((mission) => mission.rank ?? []));
  return [...ids]
    .filter((id) => data.standings?.[id])
    .map((id) => ({ id, name: data.standings[id].text.name, rep: data.standings[id].rep }))
    .sort((a, b) => a.rep - b.rep || a.name.localeCompare(b.name));
}

/** Whether someone with that much rep is offered it. Missions that ask for no rank are open to everyone. */
export function open(data, mission, rep) {
  const [low, high] = (mission.rank ?? []).map((id) => data.standings?.[id]?.rep);
  return !(low > rep) && !(high < rep);
}
