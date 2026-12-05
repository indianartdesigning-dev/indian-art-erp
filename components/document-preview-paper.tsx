"use client";

import {
  Children,
  cloneElement,
  isValidElement,
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  DocumentItemPreviewTable,
  hasAnyDocumentItemSize,
  type DocumentItemPreviewTableProps,
} from "@/components/document-column-settings";
import { calibratedContentScale, type DocumentLetterheadSettings } from "@/lib/company-types";

type DocumentPreviewPaperProps = {
  kind: "invoice" | "quotation";
  documentNumber: string;
  letterheadSettings: DocumentLetterheadSettings;
  className?: string;
  style?: React.CSSProperties;
  tallyGSTStandard?: boolean;
  children: ReactNode;
};

const pageFooterHeightMm = 5;
const paginationHeightTolerancePx = 2;

function hasDataAttribute(child: ReactNode, attribute: string): child is ReactElement {
  return isValidElement(child)
    && typeof child.props === "object"
    && child.props !== null
    && attribute in child.props;
}

export default function DocumentPreviewPaper({
  kind,
  documentNumber,
  letterheadSettings,
  className,
  style,
  tallyGSTStandard = false,
  children,
}: DocumentPreviewPaperProps) {
  const {
    letterheadImage,
    letterheadTopMarginMm: topMarginMm,
    letterheadBottomMarginMm: bottomMarginMm,
    letterheadContentScalePercent,
  } = letterheadSettings;
  const contentScale = calibratedContentScale(letterheadContentScalePercent);
  const contentDensityStyle: React.CSSProperties & {
    "--doc-density": string;
    "--doc-line-height": string;
  } = {
    "--doc-density": String(contentScale),
    "--doc-line-height": "calc(1.22 + (var(--doc-density) - 1) * 0.35)",
    lineHeight: "var(--doc-line-height)",
  };
  const densitySectionGap = "calc(1px * var(--doc-density, 1))";
  const childElements = Children.toArray(children);
  const tableIndex = childElements.findIndex((child) =>
    isValidElement(child) && child.type === DocumentItemPreviewTable
  );
  const itemTable = tableIndex >= 0
    ? childElements[tableIndex] as ReactElement<DocumentItemPreviewTableProps>
    : null;
  const pageHeaderChild = childElements.find((child) => hasDataAttribute(child, "data-document-page-header"));
  const pageHeader = pageHeaderChild as ReactElement<{ children?: ReactNode }> | undefined;
  const repeatedHeader = pageHeader
    ? cloneElement(pageHeader, {}, Children.toArray(pageHeader.props.children).filter(
      (child) => !hasDataAttribute(child, "data-document-page-one-only"),
    ))
    : null;
  const items = itemTable?.props.items ?? [];
  const hasAnySize = hasAnyDocumentItemSize(items);
  const itemCount = items.length;
  const allAfterTable = tableIndex >= 0 ? childElements.slice(tableIndex + 1) : [];
  const repeatedFooterChild = tallyGSTStandard
    ? allAfterTable.find((child) => hasDataAttribute(child, "data-document-repeated-footer"))
    : undefined;
  const repeatedSummaryChild = tallyGSTStandard
    ? allAfterTable.find((child) => hasDataAttribute(child, "data-document-repeated-summary"))
    : undefined;
  const afterTable = allAfterTable.filter(
    (child) => child !== repeatedFooterChild && child !== repeatedSummaryChild,
  );
  const summarySection = afterTable.length > 0
    ? <div key="document-summary" className="flow-root shrink-0" style={{ marginTop: densitySectionGap }}>{afterTable}</div>
    : null;
  const taxSummarySection = repeatedSummaryChild
    ? <div key="document-tax-summary" className="flow-root shrink-0" style={{ marginTop: densitySectionGap }}>{repeatedSummaryChild}</div>
    : null;
  const footerSection = repeatedFooterChild
    ? <div key="document-footer" className="flow-root shrink-0" style={{ marginTop: densitySectionGap }}>{repeatedFooterChild}</div>
    : null;
  const trailingSections = [summarySection, taxSummarySection, footerSection]
    .filter((section): section is ReactElement => section !== null);
  const pageLayoutKey = `${documentNumber}:${itemCount}:${tallyGSTStandard}:${topMarginMm}:${bottomMarginMm}:${letterheadSettings.letterheadLeftPaddingMm}:${letterheadSettings.letterheadRightPaddingMm}:${letterheadContentScalePercent}`;
  const [pagination, setPagination] = useState({
    key: pageLayoutKey,
    pageSizes: [itemCount],
    separateSummaryPage: false,
    sectionPageIndexes: [] as number[],
  });
  const [previewScale, setPreviewScale] = useState(1);
  const [measurementEnabled, setMeasurementEnabled] = useState(false);
  const pageSizes = pagination.key === pageLayoutKey ? pagination.pageSizes : [itemCount];
  const separateSummaryPage = pagination.key === pageLayoutKey && pagination.separateSummaryPage;
  const trailingSectionCount = (afterTable.length > 0 ? 1 : 0)
    + (repeatedSummaryChild ? 1 : 0)
    + (repeatedFooterChild ? 1 : 0);
  const sectionPageIndexes = pagination.key === pageLayoutKey
    && pagination.sectionPageIndexes.length === trailingSectionCount
    ? pagination.sectionPageIndexes
    : Array.from({ length: trailingSectionCount }, () => pageSizes.length - 1);
  const pageCount = Math.max(
    pageSizes.length + (separateSummaryPage ? 1 : 0),
    sectionPageIndexes.reduce((count, pageIndex) => Math.max(count, pageIndex + 1), 0),
  );
  const beforeTable = (tableIndex >= 0 ? childElements.slice(0, tableIndex) : childElements)
    .filter((child) => child !== pageHeaderChild);
  const repeatedBeforeTable = beforeTable.filter(
    (child) => !hasDataAttribute(child, "data-document-page-one-only"),
  );
  const measurementIntroRef = useRef<HTMLDivElement>(null);
  const measurementRepeatedHeaderRef = useRef<HTMLDivElement>(null);
  const measurementTableRef = useRef<HTMLDivElement>(null);
  const measurementFooterRef = useRef<HTMLDivElement>(null);
  const measurementRepeatedFooterRef = useRef<HTMLDivElement>(null);
  const measurementRepeatedSummaryRef = useRef<HTMLDivElement>(null);
  const contentAreaRefs = useRef<Array<HTMLDivElement | null>>([]);
  const previewRootRef = useRef<HTMLDivElement>(null);
  const pendingPrintPreparationRef = useRef<(() => void) | null>(null);
  const paperStyle: React.CSSProperties & { "--document-letterhead-image"?: string } = {
    ...style,
    "--document-letterhead-image": letterheadImage ? `url("${letterheadImage}")` : undefined,
  };

  useEffect(() => {
    const updateScale = () => {
      const pageWidthPx = 210 * 96 / 25.4;
      const availableWidthPx = Math.max(1, window.innerWidth - 24);
      const mobile = window.innerWidth < 768;
      setPreviewScale(mobile ? Math.min(1, availableWidthPx / pageWidthPx) : 1);
      setMeasurementEnabled(!mobile || pendingPrintPreparationRef.current !== null);
    };
    updateScale();
    window.addEventListener("resize", updateScale);
    return () => window.removeEventListener("resize", updateScale);
  }, []);

  useEffect(() => {
    const previewRoot = previewRootRef.current;
    if (!previewRoot) return;
    const prepareForPrint = (event: Event) => {
      const resolve = (event as CustomEvent<{ resolve: () => void }>).detail?.resolve;
      if (!resolve) return;
      pendingPrintPreparationRef.current = resolve;
      setMeasurementEnabled(true);
    };
    const releasePrintMeasurement = () => {
      pendingPrintPreparationRef.current = null;
      if (window.innerWidth < 768) setMeasurementEnabled(false);
    };
    previewRoot.addEventListener("document-preview-prepare-print", prepareForPrint);
    previewRoot.addEventListener("document-preview-print-copy-created", releasePrintMeasurement);
    return () => {
      previewRoot.removeEventListener("document-preview-prepare-print", prepareForPrint);
      previewRoot.removeEventListener("document-preview-print-copy-created", releasePrintMeasurement);
    };
  }, []);

  useLayoutEffect(() => {
    if (!measurementEnabled) return;
    let active = true;
    let measurementTimer: number | undefined;
    let measurementFrame: number | undefined;
    const measure = () => {
      if (!active || !itemTable) return;
      const currentLastPageHeight = contentAreaRefs.current[pageCount - 1]?.getBoundingClientRect().height ?? 0;
      const intermediatePageExtraHeight = tallyGSTStandard ? pageFooterHeightMm * 96 / 25.4 : 0;
      const firstPageAvailableHeight = pageCount > 1
        ? contentAreaRefs.current[0]?.getBoundingClientRect().height ?? currentLastPageHeight
        : currentLastPageHeight + intermediatePageExtraHeight;
      const continuationPageAvailableHeight = pageCount > 2
        ? contentAreaRefs.current[1]?.getBoundingClientRect().height ?? firstPageAvailableHeight
        : currentLastPageHeight + intermediatePageExtraHeight;
      const finalPageAvailableHeight = currentLastPageHeight || firstPageAvailableHeight;
      const table = measurementTableRef.current?.querySelector("table");
      if (firstPageAvailableHeight <= 0 || finalPageAvailableHeight <= 0 || !table) return;

      const rows = Array.from(table.querySelectorAll<HTMLTableRowElement>("tbody tr"));
      const rowHeights = rows.map((row) => row.getBoundingClientRect().height);
      const rowsHeight = rowHeights.reduce((total, height) => total + height, 0);
      const tableHeight = measurementTableRef.current?.getBoundingClientRect().height ?? 0;
      const tableChromeHeight = Math.max(0, tableHeight - rowsHeight);
      const introHeight = measurementIntroRef.current?.getBoundingClientRect().height ?? 0;
      const repeatedHeaderHeight = measurementRepeatedHeaderRef.current?.getBoundingClientRect().height ?? 0;
      const footerHeight = measurementFooterRef.current?.getBoundingClientRect().height ?? 0;
      const repeatedSummaryHeight = measurementRepeatedSummaryRef.current?.getBoundingClientRect().height ?? 0;
      const repeatedFooterHeight = measurementRepeatedFooterRef.current?.getBoundingClientRect().height ?? 0;
      const sectionHeights = [
        ...(afterTable.length > 0 ? [footerHeight] : []),
        ...(repeatedSummaryChild ? [repeatedSummaryHeight] : []),
        ...(repeatedFooterChild ? [repeatedFooterHeight] : []),
      ];
      const repeatedSectionsHeight = repeatedFooterHeight + repeatedSummaryHeight;
      const hasFinalSections = sectionHeights.length > 0;

      const fitFromStart = (
        start: number,
        end: number,
        headerHeight: number,
        availableHeight: number,
        summaryHeight = 0,
        includeRepeatedSections = false,
      ) => {
        let count = 0;
        let usedHeight = tableChromeHeight + headerHeight + summaryHeight
          + (includeRepeatedSections ? repeatedSectionsHeight : 0);
        const heightAllowance = summaryHeight > 0 ? 0 : paginationHeightTolerancePx;
        while (
          start + count < end
          && usedHeight + rowHeights[start + count] <= availableHeight + heightAllowance
        ) {
          usedHeight += rowHeights[start + count];
          count += 1;
        }
        return count;
      };
      const packRows = (end: number) => {
        const sizes: number[] = [];
        let cursor = 0;
        while (cursor < end) {
          const isFirstPage = sizes.length === 0;
          const count = fitFromStart(
            cursor,
            end,
            isFirstPage ? introHeight : repeatedHeaderHeight,
            isFirstPage ? firstPageAvailableHeight : continuationPageAvailableHeight,
          );
          if (count === 0 && isFirstPage) {
            sizes.push(0);
            continue;
          }
          const packedCount = count || 1;
          sizes.push(packedCount);
          cursor += packedCount;
        }
        return sizes;
      };
      const moveFinalRowsToPreviousPages = (sizes: number[]) => {
        const balancedSizes = [...sizes];
        while (balancedSizes.length > 1 && balancedSizes[balancedSizes.length - 1] > 1) {
          const previousPageIndex = balancedSizes.length - 2;
          const previousPageStart = balancedSizes
            .slice(0, previousPageIndex)
            .reduce((total, count) => total + count, 0);
          const previousPageCount = balancedSizes[previousPageIndex];
          const isFirstPage = previousPageIndex === 0;
          const availableCount = fitFromStart(
            previousPageStart,
            previousPageStart + previousPageCount + 1,
            isFirstPage ? introHeight : repeatedHeaderHeight,
            isFirstPage ? firstPageAvailableHeight : continuationPageAvailableHeight,
          );
          if (availableCount <= previousPageCount) break;
          balancedSizes[previousPageIndex] += 1;
          balancedSizes[balancedSizes.length - 1] -= 1;
        }
        return balancedSizes;
      };

      let nextPageSizes: number[];
      let nextSeparateSummaryPage = false;
      let nextSectionPageIndexes: number[] = [];
      if (tallyGSTStandard) {
        nextPageSizes = packRows(rowHeights.length);
        if (nextPageSizes.length === 0) nextPageSizes = [0];
        let currentPageIndex = nextPageSizes.length - 1;
        const currentPageStart = nextPageSizes
          .slice(0, currentPageIndex)
          .reduce((total, count) => total + count, 0);
        const currentPageItemCount = nextPageSizes[currentPageIndex] ?? 0;
        let usedHeight = currentPageIndex === 0 ? introHeight : repeatedHeaderHeight;
        if (currentPageItemCount > 0 || rowHeights.length === 0) usedHeight += tableChromeHeight;
        for (let index = currentPageStart; index < currentPageStart + currentPageItemCount; index += 1) {
          usedHeight += rowHeights[index];
        }
        let availableHeight = currentPageIndex === 0 && nextPageSizes.length === 1
          ? finalPageAvailableHeight
          : currentPageIndex === 0 ? firstPageAvailableHeight : finalPageAvailableHeight;

        for (const sectionHeight of sectionHeights) {
          if (usedHeight + sectionHeight > availableHeight) {
            currentPageIndex = nextPageSizes.length;
            nextPageSizes.push(0);
            usedHeight = repeatedHeaderHeight;
            availableHeight = finalPageAvailableHeight;
          }
          nextSectionPageIndexes.push(currentPageIndex);
          usedHeight += sectionHeight;
        }
      } else if (rowHeights.length === 0) {
        nextPageSizes = [0];
      } else if (!hasFinalSections) {
        nextPageSizes = packRows(rowHeights.length);
      } else {
        const firstPageFinalCount = fitFromStart(
          0,
          rowHeights.length,
          introHeight,
          finalPageAvailableHeight,
          footerHeight,
          true,
        );
        if (firstPageFinalCount === rowHeights.length) {
          nextPageSizes = [rowHeights.length];
        } else {
          let finalPageCount = 0;
          let usedHeight = tableChromeHeight + repeatedHeaderHeight + footerHeight + repeatedSectionsHeight;
          for (let index = rowHeights.length - 1; index >= 0; index -= 1) {
            if (usedHeight + rowHeights[index] > finalPageAvailableHeight) break;
            usedHeight += rowHeights[index];
            finalPageCount += 1;
          }

          if (finalPageCount === rowHeights.length) {
            const firstPageWithoutSummary = fitFromStart(
              0,
              rowHeights.length,
              introHeight,
              firstPageAvailableHeight,
            );
            if (firstPageWithoutSummary === rowHeights.length) {
              nextPageSizes = [rowHeights.length];
              nextSeparateSummaryPage = true;
            } else {
              finalPageCount = rowHeights.length - firstPageWithoutSummary;
              const prefixPages = firstPageWithoutSummary > 0
                ? packRows(firstPageWithoutSummary)
                : [0];
              nextPageSizes = moveFinalRowsToPreviousPages([...prefixPages, finalPageCount]);
            }
          } else if (finalPageCount > 0) {
            nextPageSizes = moveFinalRowsToPreviousPages([
              ...packRows(rowHeights.length - finalPageCount),
              finalPageCount,
            ]);
          } else {
            nextPageSizes = packRows(rowHeights.length);
            nextSeparateSummaryPage = true;
          }
        }
      }

      if (nextPageSizes.length === 0) nextPageSizes = [0];

      setPagination((current) => {
        const samePageSizes = current.pageSizes.length === nextPageSizes.length
          && current.pageSizes.every((size, index) => size === nextPageSizes[index]);
        const sameSectionPageIndexes = current.sectionPageIndexes.length === nextSectionPageIndexes.length
          && current.sectionPageIndexes.every((pageIndex, index) => pageIndex === nextSectionPageIndexes[index]);
        if (current.key === pageLayoutKey && samePageSizes
          && current.separateSummaryPage === nextSeparateSummaryPage
          && sameSectionPageIndexes) return current;
        return {
          key: pageLayoutKey,
          pageSizes: nextPageSizes,
          separateSummaryPage: nextSeparateSummaryPage,
          sectionPageIndexes: nextSectionPageIndexes,
        };
      });
      const resolvePrintPreparation = pendingPrintPreparationRef.current;
      if (resolvePrintPreparation) {
        window.requestAnimationFrame(() => {
          window.setTimeout(() => {
            if (pendingPrintPreparationRef.current !== resolvePrintPreparation) return;
            pendingPrintPreparationRef.current = null;
            resolvePrintPreparation();
          }, 0);
        });
      }
    };

    if (typeof window === "undefined") return;
    const scheduleMeasure = () => {
      if (!active) return;
      if (measurementTimer !== undefined) window.clearTimeout(measurementTimer);
      if (measurementFrame !== undefined) window.cancelAnimationFrame(measurementFrame);
      measurementTimer = window.setTimeout(() => {
        measurementFrame = window.requestAnimationFrame(() => {
          measurementFrame = undefined;
          measure();
        });
      }, 150);
    };
    if (typeof ResizeObserver === "undefined") {
      scheduleMeasure();
      return () => {
        active = false;
        if (measurementTimer !== undefined) window.clearTimeout(measurementTimer);
        if (measurementFrame !== undefined) window.cancelAnimationFrame(measurementFrame);
      };
    }
    const observer = new ResizeObserver(scheduleMeasure);
    [measurementIntroRef.current, measurementRepeatedHeaderRef.current, measurementTableRef.current, measurementFooterRef.current, measurementRepeatedFooterRef.current, measurementRepeatedSummaryRef.current]
      .forEach((element) => { if (element) observer.observe(element); });
    contentAreaRefs.current.slice(0, pageCount).forEach((element) => {
      if (element) observer.observe(element);
    });
    const frame = window.requestAnimationFrame(scheduleMeasure);
    if (typeof document !== "undefined" && document.fonts?.ready) {
      void document.fonts.ready.then(scheduleMeasure);
    }

    return () => {
      active = false;
      if (measurementTimer !== undefined) window.clearTimeout(measurementTimer);
      if (measurementFrame !== undefined) window.cancelAnimationFrame(measurementFrame);
      window.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [afterTable.length, itemCount, itemTable, measurementEnabled, pageCount, pageLayoutKey, repeatedFooterChild, repeatedSummaryChild, tallyGSTStandard]);

  return (
    <div
      data-preview-mobile-scale-wrapper
      className="shrink-0"
      style={{
        width: `${210 * previewScale}mm`,
        height: `${(pageCount * 297 * 96 / 25.4 + Math.max(0, pageCount - 1) * 16) * previewScale}px`,
      }}
    >
    <div
      data-document-preview={kind}
      data-document-preview-number={documentNumber}
      data-document-measurement-state={measurementEnabled ? "ready" : "deferred"}
      ref={previewRootRef}
      className="flex w-[210mm] flex-col gap-4 print:gap-0"
      style={{
        ...paperStyle,
        transform: previewScale < 1 ? `scale(${previewScale})` : undefined,
        transformOrigin: "top left",
      }}
    >
      {measurementEnabled && <div
        aria-hidden="true"
        data-print-exclude
        className={`pointer-events-none invisible fixed left-[-10000px] top-0 ${tallyGSTStandard ? "w-[190mm]" : "w-[210mm]"} ${className ?? ""}`}
        style={{ ...style, width: tallyGSTStandard ? "190mm" : "210mm" }}
      >
        <div data-doc-density-root className="w-full" style={contentDensityStyle}>
          <div ref={measurementIntroRef} className="flow-root">
            {pageHeader}
            {beforeTable}
          </div>
          <div ref={measurementRepeatedHeaderRef} className="flow-root">
            {repeatedHeader}
            {repeatedBeforeTable}
          </div>
          {itemTable && (
            <div ref={measurementTableRef} className="flow-root">
              {cloneElement(itemTable, { items, hasAnySize })}
            </div>
          )}
          <div ref={measurementFooterRef} className="flow-root">{summarySection}</div>
          {repeatedSummaryChild && (
            <div ref={measurementRepeatedSummaryRef} className="flow-root">
              {taxSummarySection}
            </div>
          )}
          {repeatedFooterChild && (
            <div ref={measurementRepeatedFooterRef} className="flow-root">
              {footerSection}
            </div>
          )}
        </div>
      </div>}
      {Array.from({ length: pageCount }, (_, pageIndex) => {
        const pageItemCount = pageSizes[pageIndex] ?? 0;
        const hasItemTable = Boolean(itemTable)
          && pageIndex < pageSizes.length
          && (itemCount === 0 ? pageIndex === 0 : pageItemCount > 0);
        const pageItemStart = pageSizes.slice(0, pageIndex).reduce((total, count) => total + count, 0);
        const pageItems = hasItemTable ? items.slice(pageItemStart, pageItemStart + pageItemCount) : [];
        const isFirstPage = pageIndex === 0;
        const isLastPage = pageIndex === pageCount - 1;
        const contentBottomMm = bottomMarginMm + (tallyGSTStandard && !isLastPage ? 0 : pageFooterHeightMm);
        const contentAreaStyle: React.CSSProperties & { "--document-content-area-bottom"?: string } = {
          top: `${topMarginMm + (tallyGSTStandard ? 10 : 0)}mm`,
          bottom: `${contentBottomMm}mm`,
        };
        if (tallyGSTStandard) {
          contentAreaStyle["--document-content-area-bottom"] = `${contentBottomMm}mm`;
        }
        return (
          <div
            key={`${documentNumber}-page-${pageIndex + 1}`}
            data-document-preview-page
            className={`document-preview-page relative box-border h-[297mm] w-[210mm] shrink-0 overflow-hidden bg-white ${tallyGSTStandard ? "document-preview-page--tally-gst" : ""} ${className ?? ""}`}
            style={{
              ...style,
              width: "210mm",
              height: "297mm",
              backgroundImage: letterheadImage ? "var(--document-letterhead-image)" : undefined,
              backgroundSize: "100% 297mm",
              backgroundRepeat: "no-repeat",
            }}
          >
            {tallyGSTStandard && (
              <div
                aria-hidden="true"
                data-document-page-frame
                className="absolute inset-x-[5mm] border border-slate-800"
                style={{
                  top: `${topMarginMm}mm`,
                  bottom: `${bottomMarginMm}mm`,
                }}
              />
            )}
            <div
              ref={(element) => { contentAreaRefs.current[pageIndex] = element; }}
              className={`absolute overflow-hidden ${tallyGSTStandard ? "inset-x-[10mm]" : "inset-x-0"}`}
              data-document-content-area={tallyGSTStandard || undefined}
              style={contentAreaStyle}
            >
              <div
                data-doc-density-root
                data-document-preview-content
                className={tallyGSTStandard ? "flex h-full w-full flex-col justify-start" : "w-full"}
                style={contentDensityStyle}
              >
                {isFirstPage && (
                  <div className={tallyGSTStandard ? "flow-root shrink-0" : "flow-root"}>
                    {pageHeader}
                    {beforeTable}
                  </div>
                )}
                {!isFirstPage && repeatedHeader && (
                  <div className={tallyGSTStandard ? "flow-root shrink-0" : "flow-root"}>
                    {repeatedHeader}
                    {repeatedBeforeTable}
                  </div>
                )}
                {hasItemTable && itemTable && cloneElement(itemTable, {
                  key: `${documentNumber}-items-${pageIndex}`,
                  items: pageItems,
                  itemIndexOffset: pageItemStart,
                  hasAnySize,
                })}
                {tallyGSTStandard && trailingSections.flatMap((section, sectionIndex) =>
                  sectionPageIndexes[sectionIndex] === pageIndex ? [section] : []
                )}
                {tallyGSTStandard && !isLastPage && (
                  <div className="mt-auto shrink-0 border-t border-slate-300 py-1 text-center text-[8px] leading-3 text-slate-500">
                    Page {pageIndex + 1} of {pageCount} | Continued on next page...
                  </div>
                )}
                {!tallyGSTStandard && isLastPage && (
                  <>
                    {summarySection}
                    {taxSummarySection}
                    {footerSection}
                  </>
                )}
              </div>
            </div>
            {(!tallyGSTStandard || isLastPage) && (
              <div
                data-document-page-indicator
                className="absolute inset-x-0 mx-auto text-center text-[9px] leading-none text-slate-500"
                style={{ bottom: `${bottomMarginMm + 2}mm` }}
              >
                Page {pageIndex + 1} of {pageCount}
              </div>
            )}
          </div>
        );
      })}
    </div>
    </div>
  );
}
