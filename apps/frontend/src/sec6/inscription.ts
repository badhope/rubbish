import letters from './inscription.json'

const known = new Set(letters.zh)

/**
 * Whether a title can be set in the inscription letter. The font holds only the characters of the site's fixed titles;
 * a title with one missing character would come out in two letters, so it stays in the text face instead.
 */
export function inscribed(title: unknown): title is string {
  return typeof title === 'string' && title.length > 0 && [...title].every((char) => char.charCodeAt(0) < 0x2e80 ? char.charCodeAt(0) < 0x7f || char === '·' : known.has(char))
}
