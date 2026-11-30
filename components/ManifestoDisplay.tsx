import React, { useEffect, useId, useRef, useState } from 'react';

export const MANIFESTO_COLLAPSED_LINES = 5;
export const MANIFESTO_LINE_HEIGHT_PX = 24;
export const MANIFESTO_COLLAPSED_HEIGHT_PX = MANIFESTO_COLLAPSED_LINES * MANIFESTO_LINE_HEIGHT_PX;

export function shouldShowManifestoToggle(contentHeight: number, collapsedHeight = MANIFESTO_COLLAPSED_HEIGHT_PX): boolean {
  return contentHeight > collapsedHeight + 1;
}

interface ManifestoDisplayProps {
  manifesto: string;
}

export const ManifestoDisplay: React.FC<ManifestoDisplayProps> = ({ manifesto }) => {
  const [expanded, setExpanded] = useState(false);
  const [hasOverflow, setHasOverflow] = useState(false);
  const [contentHeight, setContentHeight] = useState(MANIFESTO_COLLAPSED_HEIGHT_PX);
  const manifestoId = useId();
  const contentRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const content = contentRef.current;
    if (!content) return;

    const measureContent = () => {
      const fullHeight = content.scrollHeight;
      setContentHeight(fullHeight);
      setHasOverflow(shouldShowManifestoToggle(fullHeight));
    };

    measureContent();
    const observer = new ResizeObserver(measureContent);
    observer.observe(content);
    return () => observer.disconnect();
  }, [manifesto]);

  return (
    <div className="min-w-0 max-w-full">
      <p
        ref={contentRef}
        id={manifestoId}
        className="text-sm leading-6 text-gray-600 italic whitespace-pre-wrap break-words"
        style={{
          maxHeight: expanded ? `${contentHeight}px` : `${MANIFESTO_COLLAPSED_HEIGHT_PX}px`,
          overflow: 'hidden',
          transition: 'max-height 240ms ease',
        }}
      >
        “{manifesto}”
      </p>
      {hasOverflow && (
        <button
          type="button"
          className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-emerald-700 underline decoration-emerald-300 underline-offset-2 transition-colors hover:text-emerald-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 rounded"
          aria-expanded={expanded}
          aria-controls={manifestoId}
          onClick={(event) => {
            event.stopPropagation();
            setExpanded((current) => !current);
          }}
        >
          {expanded ? 'Show less' : 'Read more'}
        </button>
      )}
    </div>
  );
};
