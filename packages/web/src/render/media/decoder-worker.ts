/** The worker of `workerCodec`. */

import { decoderService } from './decoder-service.ts';
import type { DecoderOrder } from './decoder-service.ts';

const follow = decoderService(
  (init) => new VideoDecoder(init),
  (news) => self.postMessage(news, { transfer: news.frame === null ? [] : [news.frame] }),
  () => self.close(),
);

self.onmessage = (event: MessageEvent<DecoderOrder>) => follow(event.data);
