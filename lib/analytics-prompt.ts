/** The first optional choice should not compete with an active journey,
 * map controls, station guides or other task pages. The same standalone
 * function is embedded in the pre-paint hint and used after hydration. */
export function analyticsPromptEntry(path: string, search: string, hash: string): boolean {
  if (/^\/(?:tehran|mashhad|isfahan|tabriz|shiraz)?\/?$/.test(path)) return !hash;
  if (!/^\/(?:tehran\/|mashhad\/|isfahan\/|tabriz\/|shiraz\/|cities\/)?route\/?$/.test(path)) return false;
  const params = new URLSearchParams(search);
  return !["from", "to", "op", "dp", "at", "arrive"].some(key => params.has(key));
}
