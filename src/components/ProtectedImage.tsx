import type { ImgHTMLAttributes, MouseEvent } from 'react';

/**
 * An <img> that, when `protect` is set, can't be saved via the browser's own
 * image functions: right-click "Bild speichern", drag-out to the desktop, and
 * -- the one plain `onContextMenu` blocking never covered -- the mobile
 * long-press "Bild sichern"/"Bild herunterladen" menu (iOS Safari ignores
 * contextmenu prevention for that menu entirely).
 *
 * How: the <img> itself gets `pointer-events: none` + `-webkit-touch-callout:
 * none` (the `.protected-img` class in index.css), and a transparent "shield"
 * <div> is laid over it. A long-press/right-click then lands on that plain
 * div, which has no image to offer a save menu for, while normal clicks
 * (opening the lightbox) still work through the shield's own onClick.
 *
 * The parent must be `position: relative` (every usage already is, for the
 * watermark overlay). Render this *before* any overlaid buttons in the DOM so
 * those still sit above the shield and stay clickable.
 *
 * Same caveat as the watermark itself: a deterrent against casual saving,
 * not DRM -- the file is still reachable via dev tools / the network tab.
 */
export function ProtectedImage({
  protect,
  onClick,
  className = '',
  ...imgProps
}: ImgHTMLAttributes<HTMLImageElement> & { protect: boolean }) {
  if (!protect) {
    return <img {...imgProps} onClick={onClick} className={className} />;
  }
  const block = (e: MouseEvent) => e.preventDefault();
  return (
    <>
      <img
        {...imgProps}
        draggable={false}
        onContextMenu={block}
        className={`${className} protected-img`}
      />
      <div
        className={`absolute inset-0 protected-img-shield ${onClick ? 'cursor-zoom-in' : ''}`}
        onClick={onClick as unknown as (e: MouseEvent<HTMLDivElement>) => void}
        onContextMenu={block}
        onDragStart={block}
        aria-hidden="true"
      />
    </>
  );
}
