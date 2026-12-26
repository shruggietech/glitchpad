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
    self.postMessage({ document }, { transfer: document.media });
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
