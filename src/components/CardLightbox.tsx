'use client';

import Lightbox from 'yet-another-react-lightbox';
import Zoom from 'yet-another-react-lightbox/plugins/zoom';
import 'yet-another-react-lightbox/styles.css';

interface CardLightboxProps {
  open: boolean;
  index: number;
  slides: Array<{ src: string; alt?: string }>;
  onClose: () => void;
}

export default function CardLightbox({ open, index, slides, onClose }: CardLightboxProps) {
  const isSingleSlide = slides.length <= 1;

  return (
    <Lightbox
      open={open}
      close={onClose}
      slides={slides}
      index={index}
      plugins={[Zoom]}
      carousel={{ finite: isSingleSlide }}
      controller={{ closeOnBackdropClick: true, closeOnPullDown: true }}
      zoom={{
        maxZoomPixelRatio: 4,
        zoomInMultiplier: 2,
        doubleTapDelay: 300,
        doubleClickDelay: 300,
        doubleClickMaxStops: 2,
        keyboardMoveDistance: 50,
        wheelZoomDistanceFactor: 100,
        pinchZoomDistanceFactor: 100,
        scrollToZoom: true,
      }}
      render={
        isSingleSlide
          ? {
              buttonPrev: () => null,
              buttonNext: () => null,
            }
          : undefined
      }
    />
  );
}
