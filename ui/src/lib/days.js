// Day headings and word search for the lists read from the logs (SERVERS, WHERE I LEFT IT).
// The logs are kept for good, so another year's day says its year. The formats are built once: lists run long.
const [same, other] = [undefined, 'numeric'].map((year) => new Intl.DateTimeFormat([], { weekday: 'short', day: 'numeric', month: 'short', year }));
export function day(at) {
  const date = new Date(at);
  if (isNaN(date)) return 'Unknown day'; // a damaged log line
  return (date.getFullYear() === new Date().getFullYear() ? same : other).format(date);
}

/** Whether a text holds every word typed, in any order. */
export function matcher(query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return (text) => words.every((word) => text.toLowerCase().includes(word));
}
