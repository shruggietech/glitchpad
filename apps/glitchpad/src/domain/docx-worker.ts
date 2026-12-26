import 'core-js/stable';
import { OfficeError } from './docx-contract';
import { convertDocx } from './docx-conversion';

import {
  lockPdfWorkerDynamicCode,
  lockPdfWorkerExternalResources,
} from './pdf-worker-policy';
lockPdfWorkerDynamicCode(self);
lockPdfWorkerExternalResources(self);

self.onmessage = async ({
  data,
}: MessageEvent<{ bytes: Uint8Array; platform: 'desktop' | 'android' }>) => {
  try {
    const document = await convertDocx(data.bytes, data.platform);
    // Chromium 69 only accepts the positional transferable list.
    const worker = self as unknown as {
      postMessage(value: unknown, transfer: Transferable[]): void;
    };
    worker.postMessage({ document }, document.media);
  } catch (error) {
    self.postMessage({
      failure:
        error instanceof OfficeError
          ? error.reason
          : error instanceof RangeError
            ? 'limit'
            : 'invalid',
    });
  }
};
