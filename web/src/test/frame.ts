import { fireEvent } from "@testing-library/react";

/** jsdom doesn't load an iframe's srcdoc: put it in the frame's document and say it loaded, as a browser does. */
export function loadFrame(frame: HTMLIFrameElement): void {
  const doc = frame.contentDocument!;
  doc.open();
  doc.write(frame.srcdoc);
  doc.close();
  fireEvent.load(frame);
}
