export type Hours = { readonly from: number; readonly to: number };

const DAY_MINUTES = 1440;

export const hoursOf = (text: string): Hours | null => {
  const found = /^(\d{1,2})-(\d{1,2})$/u.exec(text);
  if (found === null) {
    return null;
  }
  const from = Number(found[1]);
  const to = Number(found[2]);
  return from > 23 || to > 23 || from === to ? null : { from, to };
};

export const minutesUntilOpen = (hours: Hours, minuteOfDay: number): number => {
  const from = hours.from * 60;
  const to = hours.to * 60;
  const open =
    from < to ? from <= minuteOfDay && minuteOfDay < to : from <= minuteOfDay || minuteOfDay < to;
  return open ? 0 : (from - minuteOfDay + DAY_MINUTES) % DAY_MINUTES;
};
