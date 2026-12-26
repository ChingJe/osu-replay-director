// The smoke test's look at a flag: the flags are files of the application that only a drawing
// reads, so a package without them would pass every other step.

/**
 * A country chosen for the thumbnail must be drawn as its flag; `until` waits, and throws when
 * the flag does not come. The counts are of the flag's green before and after.
 */
export async function drawFlag(page, until) {
  // The green of the flag of Bangladesh.
  const greenPixels = () =>
    page.evaluate(() => {
      const canvas = document.querySelector('.thumb-canvas');
      const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
      let count = 0;
      for (let at = 0; at < data.length; at += 4) {
        if (Math.hypot(data[at], data[at + 1] - 106, data[at + 2] - 78) < 30) count++;
      }
      return count;
    });
  await page.click('[data-segmented="studio-workspace"] [data-value="thumbnail"]');
  await page.click('.thumb-insp [data-tab="data"]');
  const before = await greenPixels();
  await page.click('.thumb-insp [data-select="player-country"] .select__btn');
  await page.click('.thumb-insp [data-select="player-country"] [role="option"][data-value="BD"]');
  await page.click('.thumb-insp [data-prop="option:countryAs"] [data-value="flag"]');
  const drawn = await until('the flag on the thumbnail', async () => {
    const now = await greenPixels();
    return now > before + 100 ? now : null;
  });
  return { before, drawn };
}
