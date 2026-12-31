import type { IpcMainInvokeEvent, WebContents } from 'electron';

// Only SPA hash navigation may change the URL of the application document.
export function sameDocument(url: string, entry: string) {
  return url.split('#', 1)[0] === entry;
}

export function trustedRenderer(event: IpcMainInvokeEvent, web: WebContents | undefined, entry: string) {
  try {
    if (!web || web.isDestroyed() || event.sender !== web) return false;
    const frame = event.senderFrame;
    return !!frame && frame === web.mainFrame && sameDocument(frame.url, entry);
  } catch {
    // Electron can dispose the frame before the invoke is delivered.
    return false;
  }
}
