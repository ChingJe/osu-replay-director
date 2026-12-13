/** Whether the `[General]` section of an `.osu` file asks for the flashing lights warning (`EpilepsyWarning: 1`). */
export function hasEpilepsyWarning(osu: string): boolean {
  let inGeneral = false;
  for (const raw of osu.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('[')) {
      inGeneral = line.toLowerCase() === '[general]';
      continue;
    }
    if (!inGeneral) continue;
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    if (line.slice(0, colon).trim() === 'EpilepsyWarning')
      return line.slice(colon + 1).trim() === '1';
  }
  return false;
}
