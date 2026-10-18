/**
 * Key used to detect duplicate registrations: case-, accent- and whitespace-insensitive
 * "name|dojo". "José  Cruz" at "Metro Ken" matches "jose cruz" at "metro ken".
 */
export function playerKey(name: string, dojo: string): string {
  const clean = (s: string) =>
    s
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  return `${clean(name)}|${clean(dojo)}`;
}
