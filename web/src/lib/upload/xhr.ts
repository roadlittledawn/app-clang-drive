import { TransferError, type Transport } from "./engine";

/** PUTs with XMLHttpRequest, because fetch can't report upload progress. */
export const xhrTransport: Transport = {
  put(url, body, { contentType, onProgress, signal }) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", url);
      if (contentType) xhr.setRequestHeader("content-type", contentType);
      xhr.upload.onprogress = (e) => onProgress(e.loaded);
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) resolve({ etag: xhr.getResponseHeader("etag") });
        else reject(new TransferError(`Storage answered ${xhr.status}`, xhr.status));
      };
      xhr.onerror = () => reject(new TransferError("Network error", 0));
      xhr.ontimeout = () => reject(new TransferError("Timed out", 0));
      const onAbort = () => xhr.abort();
      xhr.onabort = () => reject(signal.reason ?? new DOMException("Upload cancelled", "AbortError"));
      signal.addEventListener("abort", onAbort, { once: true });
      xhr.onloadend = () => signal.removeEventListener("abort", onAbort);
      xhr.send(body);
    });
  },
};
