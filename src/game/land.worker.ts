import { Land, type LandData } from './land';

/**
 * Terrain generation runs here, off the main thread.
 *
 * `Land.generate()` is a few million noise samples plus a road carve and a shell-scar pass: four to ten
 * seconds of solid work, and it used to freeze the page and the progress bar while the assets were
 * still downloading. As a worker it runs alongside the asset fetch, and the main thread stays free for
 * decoding and building the model set.
 */
self.onmessage = () => {
  const land = new Land();
  land.generate();
  const data: LandData = {
    base: land.base, ctrl: land.ctrl,
    trenches: land.trenches, trenchLines: land.trenchLines, craters: land.craters,
  };
  (self as unknown as Worker).postMessage(data, [land.base.buffer, land.ctrl.buffer]);
};
