"use client";

import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

const cssPixelsPerMillimeter = 96 / 25.4;

type DocumentPreviewPaperProps = {
  kind: "invoice" | "quotation";
  documentNumber: string;
  letterheadImage?: string;
  topMarginMm: number;
  bottomMarginMm: number;
  className?: string;
  style?: React.CSSProperties;
  children: ReactNode;
};

export default function DocumentPreviewPaper({
  kind,
  documentNumber,
  letterheadImage,
  topMarginMm,
  bottomMarginMm,
  className,
  style,
  children,
}: DocumentPreviewPaperProps) {
  const paperRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  useLayoutEffect(() => {
    const paper = paperRef.current;
    const content = contentRef.current;
    if (!paper || !content) return;

    let active = true;
    const measure = () => {
      const availableHeight = paper.clientHeight
        - (topMarginMm + bottomMarginMm) * cssPixelsPerMillimeter;
      const contentHeight = content.scrollHeight;
      if (availableHeight <= 0 || contentHeight <= 0) return;

      const nextScale = Math.min(1, availableHeight / contentHeight);
      setScale((currentScale) => Math.abs(currentScale - nextScale) < 0.001 ? currentScale : nextScale);
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(paper);
    observer.observe(content);
    void document.fonts.ready.then(() => {
      if (active) measure();
    });

    return () => {
      active = false;
      observer.disconnect();
    };
  }, [bottomMarginMm, children, topMarginMm]);

  return (
    <div
      ref={paperRef}
      data-document-preview={kind}
      data-document-preview-number={documentNumber}
      className={`relative box-border h-[297mm] max-h-[297mm] w-[210mm] overflow-hidden bg-white ${className ?? ""}`}
      style={{
        width: "210mm",
        height: "297mm",
        maxHeight: "297mm",
        overflow: "hidden",
        backgroundImage: letterheadImage ? `url("${letterheadImage}")` : undefined,
        backgroundSize: "100% 297mm",
        backgroundRepeat: "no-repeat",
        ...style,
      }}
    >
      <div
        className="absolute inset-x-0 overflow-hidden"
        style={{ top: `${topMarginMm}mm`, bottom: `${bottomMarginMm}mm` }}
      >
        <div
          ref={contentRef}
          data-document-preview-content
          className="w-full"
          style={{ transform: `scale(${scale})`, transformOrigin: "top center" }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
