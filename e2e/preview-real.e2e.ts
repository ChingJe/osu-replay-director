// End-to-end check of the studio's preview on a real replay (local data): the first stable replay
// of the r1 set and its beatmap set are imported, the project of the play is given the scenarios
// of `preview-rig.ts` (cuts between pieces of the play, a part cut out, a play in a group), and
// every scenario's frame in the preview is compared with the same frame of an export of it.
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { LOCAL_FILES, describeWithLocalData } from '../test-support/local-data.ts';
import type { Comparison } from './preview-rig.ts';
import {
  SCENARIOS,
  onFrameGrid,
  SPAN,
  comparePreviewWithExport,
  exactAfterMs,
  playStart,
  scenarioTimeline,
  waitForPreview,
} from './preview-rig.ts';
import { failedReplay, firstStableReplay, openReal } from './real-studio.ts';
import type { Real } from './real-studio.ts';

/** Frames of a real play on a software renderer take a while. */
const TIMEOUT = 900_000;

describeWithLocalData(
  'The studio’s preview of a real replay (local data)',
  [LOCAL_FILES.replaySetR1Manifest, LOCAL_FILES.stableInstall],
  () => {
    let real: Real;
    let start = 0;

    beforeAll(async () => {
      real = await openReal(firstStableReplay(), (project) => {
        const timeline = scenarioTimeline(project.timeline, project.layout);
        start = playStart(timeline);
        project.timeline = timeline;
        project.inOut = { in: start, out: start + SPAN };
      });
    }, TIMEOUT);

    afterAll(async () => {
      await real?.launched.close();
    });

    describeWithFfmpeg('the real replay', () => {
      it(
        'is drawn in the preview as the export draws it, frame for frame',
        async () => {
          const { page, render } = real;
          await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
          const { unequal, identical } = await comparePreviewWithExport(page, start);
          expect(unequal).toEqual([]);
          console.info(`${identical} of ${SCENARIOS.length} frames are bit for bit the export's`);
          console.info(`Exactly shown after (ms): ${exactAfterMs.join(' ')}`);
          expect(render.errors).toEqual([]);
        },
        TIMEOUT,
      );
    });
  },
);

describeWithLocalData(
  'The studio’s preview of a failed real replay (local data)',
  [LOCAL_FILES.ppPlaysManifest, LOCAL_FILES.stableInstall],
  () => {
    let real: Real;
    let start = 0;
    // The glow of the FAILED stamp (text drawn with a canvas shadow blur), on the effect and on the
    // results of a failed play, differs by one level in about a hundred pixels: what causes it is not known. A
    // different picture is far beyond it.
    const effect: Comparison = {
      span: 6000,
      tolerance: { pixels: 200, worst: 1 },
      scenarios: [
        { name: 'failure effect', at: 1000 },
        { name: 'failure effect later', at: 2200 },
      ],
    };
    const results: Comparison = {
      span: 6000,
      tolerance: { pixels: 200, worst: 1 },
      scenarios: [
        { name: 'failed results entering', at: 3000 },
        { name: 'failed results', at: 5000 },
      ],
    };

    beforeAll(async () => {
      real = await openReal(await failedReplay(), (project) => {
        const play = project.timeline.video.find((track) => track.id === 'playfield')!;
        const fail = play.clips.find((clip) => clip.kind === 'fail');
        if (fail === undefined) throw new Error('The failed play has no failure effect');
        // The span begins a second before the effect.
        start = onFrameGrid(fail.start - 1000);
        project.inOut = { in: start, out: start + effect.span };
      });
    }, TIMEOUT);

    afterAll(async () => {
      await real?.launched.close();
    });

    describeWithFfmpeg('the failed replay', () => {
      it(
        'draws its failure effect in the preview as the export does',
        async () => {
          const { page, render } = real;
          await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
          const { unequal } = await comparePreviewWithExport(page, start, effect);
          expect(unequal).toEqual([]);
          expect(render.errors).toEqual([]);
        },
        TIMEOUT,
      );

      it(
        'draws the results of the failed play in the preview as the export does',
        async () => {
          const { page } = real;
          const { unequal } = await comparePreviewWithExport(page, start, results);
          expect(unequal).toEqual([]);
        },
        TIMEOUT,
      );
    });
  },
);
