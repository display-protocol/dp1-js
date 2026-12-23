/**
 * The instant an RFC 3339 date-time names, in milliseconds since the epoch; `NaN` when it cannot
 * be read. A leap second (`:60`), which `Date.parse` refuses, reads as the second after `:59`.
 */
export function parseDateTime(value: string): number {
  const text = String(value).toUpperCase();
  const leap = /T\d\d:\d\d:60/.test(text);
  return leap ? Date.parse(text.replace(/(T\d\d:\d\d):60/, '$1:59')) + 1000 : Date.parse(text);
}
