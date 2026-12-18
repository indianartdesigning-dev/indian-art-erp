"use client";

import {
  Children,
  Fragment,
  cloneElement,
  isValidElement,
  useLayoutEffect,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type CSSProperties,
} from "react";
import {
  DocumentItemPreviewTable,
  hasAnyDocumentItemSize,
  type DocumentItemPreviewTableProps,
} from "@/components/document-column-settings";
import {
  TallyGSTStandardAnnexurePage,
  TallyGSTStandardContinuation,
} from "@/components/tally-gst-standard-document";
import {
  calibratedTableScale,
  DEFAULT_DOCUMENT_TEXT_COLOR,
  DEFAULT_TABLE_HEADER_BG_COLOR,
  isDocumentColor,
  normalizeDocumentTextColor,
  normalizeTableHeaderBgColor,
  normalizeTableHeaderTextColor,
  type DocumentLetterheadSettings,
  type DocumentFontSettings,
  type QuotationAnnexurePhoto,
} from "@/lib/company-types";

const annexurePhotosPerPage = 6;
const executiveDocumentDesignStyles = `
  [data-document-preview] {
    font-family: var(--doc-font-full, Arial, sans-serif);
  }
  [data-document-preview] :not(thead):not(thead *) {
    color: var(--doc-text-color, #000000) !important;
  }
  [data-document-preview] thead th {
    color: var(--doc-table-header-text, #0f172a) !important;
  }
  [data-document-preview] [data-document-table-header] {
    color: var(--doc-table-header-text, #0f172a) !important;
  }
  [data-document-preview] [data-document-party-name] {
    color: var(--doc-party-name-color, var(--doc-text-color, #000000)) !important;
  }
  [data-document-preview] [data-document-font-section="header"],
  [data-document-preview] header {
    font-family: var(--doc-font-header, Arial, sans-serif);
  }
  [data-document-preview] [data-document-font-section="bill-to"] {
    font-family: var(--doc-font-bill-to, Arial, sans-serif);
  }
  [data-document-preview] [data-document-font-section="ship-to"] {
    font-family: var(--doc-font-ship-to, Arial, sans-serif);
  }
  [data-document-preview] table,
  [data-document-preview] [data-document-font-section="table"] {
    font-family: var(--doc-font-table, Arial, sans-serif);
  }
  [data-document-preview] [data-document-font-section="totals-notes"],
  [data-document-preview] footer {
    font-family: var(--doc-font-totals-notes, Arial, sans-serif);
  }
  [data-document-design="classic"] table { border: 1px solid #64748b !important; border-collapse: collapse !important; }
  [data-document-design="classic"] th { border: 1px solid #64748b !important; background-color: var(--doc-table-header-bg, #1e293b) !important; color: var(--doc-table-header-text, #ffffff) !important; }
  [data-document-design="modern"] table { border: 0 !important; border-top: 3px solid #155e75 !important; }
  [data-document-design="modern"] th { border-bottom: 2px solid #155e75 !important; }
  [data-document-design="modern"] tbody tr:nth-child(even) { background: #f0f9ff !important; }
  [data-document-design="premium-dark"] table { border: 1px solid #334155 !important; }
  [data-document-design="premium-dark"] th { background-color: var(--doc-table-header-bg, #1e293b) !important; color: var(--doc-table-header-text, #ffffff) !important; }
  [data-document-design="premium-dark"] tbody tr:nth-child(even) { background: #f8fafc !important; }
  [data-document-design="minimal"] table { border: 0 !important; }
  [data-document-design="minimal"] th { border-bottom: 1px solid #94a3b8 !important; background-color: var(--doc-table-header-bg, #1e293b) !important; color: var(--doc-table-header-text, #ffffff) !important; }
  [data-document-design="minimal"] td { border-bottom: 1px solid #e2e8f0 !important; }
  [data-document-design="corporate"] table { border: 2px solid #984321 !important; }
  [data-document-design="corporate"] th { background-color: var(--doc-table-header-bg, #1e293b) !important; color: var(--doc-table-header-text, #ffffff) !important; border: 1px solid #fdba74 !important; }
  [data-document-design="bold-header"] table { border: 2px solid #263b63 !important; }
  [data-document-design="bold-header"] th { background-color: var(--doc-table-header-bg, #1e293b) !important; color: var(--doc-table-header-text, #ffffff) !important; }
  [data-document-design="elegant-gold"] table { border: 1px solid #b45309 !important; }
  [data-document-design="elegant-gold"] th { background-color: var(--doc-table-header-bg, #1e293b) !important; color: var(--doc-table-header-text, #ffffff) !important; border-bottom: 2px solid #d97706 !important; }
  [data-document-design="simple-gst"] table { border: 1px solid #17623f !important; border-collapse: separate !important; }
  [data-document-design="simple-gst"] th { background-color: var(--doc-table-header-bg, #1e293b) !important; color: var(--doc-table-header-text, #ffffff) !important; }
  [data-document-design="simple-gst"] tbody tr:nth-child(odd) { background: #f8fafc !important; }
  [data-document-design="royal-bank-ledger"] table {
    border: 1px solid #475569 !important;
    border-collapse: collapse !important;
  }
  [data-document-design="royal-bank-ledger"] th,
  [data-document-design="royal-bank-ledger"] td {
    border: 1px solid #94a3b8 !important;
  }
  [data-document-design="royal-bank-ledger"] tbody tr:nth-child(even) {
    background-color: #f8fafc !important;
  }
  [data-document-design="clean-modern-boxed"] table {
    border: 0 !important;
  }
  [data-document-design="clean-modern-boxed"] th,
  [data-document-design="clean-modern-boxed"] td {
    border-top: 0 !important;
    border-right: 0 !important;
    border-bottom: 1px solid #cbd5e1 !important;
    border-left: 0 !important;
    padding-top: 0.65rem !important;
    padding-bottom: 0.65rem !important;
  }
  [data-document-design="clean-modern-boxed"] thead th {
    border-bottom: 2px solid #94a3b8 !important;
  }
  [data-document-design="clean-modern-boxed"] tbody tr:nth-child(even) {
    background-color: #f8fafc !important;
  }
`;

type DocumentPreviewPaperProps = {
  kind: "invoice" | "quotation";
  documentNumber: string;
  letterheadSettings: DocumentLetterheadSettings;
  className?: string;
  style?: React.CSSProperties;
  tallyGSTStandard?: boolean;
  customLetterheadOverlay?: boolean;
  hideTaxSummary?: boolean;
  roundOff?: number;
  shipToLabel?: string;
  repeatPartyOnAllPages?: boolean;
  flattenPageOneOnlyFragments?: boolean;
  showPageNumbers?: boolean;
  forcePaginationMeasurement?: boolean;
  annexurePhotos?: QuotationAnnexurePhoto[];
  annexureQuotationNumber?: string;
  annexureClientName?: string;
  annexureLetterheadImage?: string;
  annexureLetterheadSettings?: DocumentLetterheadSettings;
  useLetterheadOnAnnexure?: boolean;
  calibrationApiRef?: { current: DocumentPreviewCalibrationApi | null };
  isDraggingCalibrationRef?: { current: boolean };
  fontSettings?: DocumentFontSettings;
  onPageCountChange?: (pageCount: number, contentScalePercent: number, contentDensityPercent: number, measurementVersion: number) => void;
  children: ReactNode;
};

export type DocumentPreviewCalibrationApi = {
  updateSettings: (settings: DocumentLetterheadSettings) => void;
  updateLetterheadImage: (letterheadImage: string) => void;
  requestMeasurement: () => void;
};

export function DocumentDescriptionBlock({
  description,
  leftPaddingMm,
  rightPaddingMm,
  "data-document-page-one-only": pageOneOnly,
}: {
  description?: string;
  leftPaddingMm?: number;
  rightPaddingMm?: number;
  "data-document-page-one-only"?: boolean;
}) {
  const text = description?.trim() ?? "";
  if (!text) return null;

  const subjectPrefix = /^Subject:/i.exec(text)?.[0];
  return (
    <p
      data-document-page-one-only={pageOneOnly || undefined}
      className="mt-1 mb-1 whitespace-pre-line text-[10.5pt] font-semibold leading-snug text-slate-900"
      style={{
        paddingLeft: leftPaddingMm ? `var(--doc-left-padding-mm, ${leftPaddingMm}mm)` : undefined,
        paddingRight: rightPaddingMm ? `var(--doc-right-padding-mm, ${rightPaddingMm}mm)` : undefined,
        fontSize: "calc(10.5pt * var(--doc-scale, 1))",
        lineHeight: "calc(1.22 * var(--doc-scale, 1))",
      }}
    >
      {subjectPrefix ? <><strong>{subjectPrefix}</strong>{text.slice(subjectPrefix.length)}</> : text}
    </p>
  );
}

const paginationHeightTolerancePx = 2;
const millimetersToPixels = 96 / 25.4;

function hasDataAttribute(child: ReactNode, attribute: string): child is ReactElement {
  return isValidElement(child)
    && typeof child.props === "object"
    && child.props !== null
    && attribute in child.props;
}

function flattenPageOneOnlyFragments(children: ReactNode): ReactNode[] {
  return Children.toArray(children).flatMap((child) => (
    isValidElement<{ children?: ReactNode }>(child) && child.type === Fragment
      ? flattenPageOneOnlyFragments(child.props.children)
      : [child]
  ));
}

function availablePrintablePageHeight(
  element: HTMLDivElement | null,
  topMarginMm: number,
  bottomMarginMm: number,
) {
  if (!element) return 0;
  return Math.max(
    0,
    element.getBoundingClientRect().height - (topMarginMm + bottomMarginMm) * millimetersToPixels,
  );
}

export default function DocumentPreviewPaper({
  kind,
  documentNumber,
  letterheadSettings,
  className,
  style,
  tallyGSTStandard = false,
  customLetterheadOverlay = false,
  hideTaxSummary = false,
  roundOff = 0,
  shipToLabel = "Ship To",
  repeatPartyOnAllPages = false,
  flattenPageOneOnlyFragments: flattenPageOneOnlyFragmentsEnabled = false,
  showPageNumbers = true,
  forcePaginationMeasurement = false,
  annexurePhotos = [],
  annexureQuotationNumber = "",
  annexureClientName = "",
  annexureLetterheadImage,
  annexureLetterheadSettings,
  useLetterheadOnAnnexure = false,
  calibrationApiRef,
  isDraggingCalibrationRef,
  fontSettings,
  onPageCountChange,
  children,
}: DocumentPreviewPaperProps) {
  const {
    letterheadImage,
    letterheadTopMarginMm: topMarginMm,
    letterheadBottomMarginMm: bottomMarginMm,
  } = letterheadSettings;
  const continuationTopMarginMm = customLetterheadOverlay
    ? letterheadSettings.continuationTopMarginMm ?? Math.max(topMarginMm, 44)
    : topMarginMm;
  const showCustomLetterheadSeal = customLetterheadOverlay && letterheadSettings.showSealOnLetterhead === true;
  const contentDensity = 1;
  const tableScale = calibratedTableScale(letterheadSettings.contentScalePercent);
  const contentDensityStyle: React.CSSProperties & {
    "--doc-density": string;
    "--doc-scale": string;
    "--doc-line-height": string;
    "--doc-cell-padding-top": string;
    "--doc-cell-padding-bottom": string;
    "--doc-left-padding-mm": string;
    "--doc-right-padding-mm": string;
    "--doc-top-margin-mm": string;
    "--doc-bottom-margin-mm": string;
    "--doc-table-header-bg": string;
    "--doc-table-header-text": string;
    "--doc-text-color": string;
    "--doc-party-name-color": string;
    width: string;
  } = {
    "--doc-density": String(contentDensity),
    "--doc-scale": String(tableScale),
    "--doc-line-height": "calc((1.22 + (var(--doc-density) - 1) * 0.35) * var(--doc-scale, 1))",
    "--doc-cell-padding-top": "calc(6px * var(--doc-density, 1) * var(--doc-scale, 1))",
    "--doc-cell-padding-bottom": "calc(6.5px * var(--doc-density, 1) * var(--doc-scale, 1))",
    "--doc-left-padding-mm": "0mm",
    "--doc-right-padding-mm": "0mm",
    "--doc-top-margin-mm": `${topMarginMm}mm`,
    "--doc-bottom-margin-mm": `${bottomMarginMm}mm`,
    "--doc-table-header-bg": normalizeTableHeaderBgColor(letterheadSettings.tableHeaderBgColor ?? DEFAULT_TABLE_HEADER_BG_COLOR),
    "--doc-table-header-text": normalizeTableHeaderTextColor(
      letterheadSettings.tableHeaderTextColor,
      normalizeTableHeaderBgColor(letterheadSettings.tableHeaderBgColor ?? DEFAULT_TABLE_HEADER_BG_COLOR),
    ),
    "--doc-text-color": normalizeDocumentTextColor(letterheadSettings.documentTextColor ?? DEFAULT_DOCUMENT_TEXT_COLOR),
    "--doc-party-name-color": isDocumentColor(letterheadSettings.partyNameColor)
      ? letterheadSettings.partyNameColor
      : "var(--doc-text-color, #000000)",
    width: "100%",
    lineHeight: "var(--doc-line-height)",
    fontSize: "calc(8.5pt * var(--doc-scale, 1))",
    zoom: tableScale,
  };
  const densitySectionGap = "calc(1px * var(--doc-density, 1))";
  const paginationChildren = flattenPageOneOnlyFragmentsEnabled
    ? flattenPageOneOnlyFragments(children)
    : Children.toArray(children);
  const childElements = paginationChildren
    .filter((child) => !hideTaxSummary || !hasDataAttribute(child, "data-document-repeated-summary"))
    .filter((child): child is Exclude<ReactNode, null | undefined | boolean> => child !== null && child !== undefined && typeof child !== "boolean");
  const tableIndex = childElements.findIndex((child) =>
    isValidElement(child) && child.type === DocumentItemPreviewTable
  );
  const sourceItemTable = tableIndex >= 0
    ? childElements[tableIndex] as ReactElement<DocumentItemPreviewTableProps>
    : null;
  const pageHeaderChild = childElements.find((child) => hasDataAttribute(child, "data-document-page-header"));
  const pageHeader = pageHeaderChild as ReactElement<{ children?: ReactNode }> | undefined;
  const repeatedHeaderChildren = pageHeader
    ? Children.toArray(pageHeader.props.children).filter(
      (child) => !hasDataAttribute(child, "data-document-page-one-only"),
    )
    : [];
  const repeatedHeader = pageHeader && repeatedHeaderChildren.length > 0
    ? cloneElement(pageHeader, {}, repeatedHeaderChildren)
    : null;
  const sourceItemTemplateId = sourceItemTable?.props.templateId ?? "";
  const itemTemplateId = ["architectural-minimal", "corporate-double-frame", "modern-accent-sidebar"]
    .includes(sourceItemTemplateId)
    ? "executive-striped"
    : sourceItemTemplateId;
  const itemTable = sourceItemTable && sourceItemTemplateId !== itemTemplateId
    ? cloneElement(sourceItemTable, { templateId: itemTemplateId })
    : sourceItemTable;
  const items = itemTable?.props.items ?? [];
  const itemLayoutSignature = JSON.stringify(items.map((item) => [
    item.productName,
    item.productDescription,
    item.headingFontSize ?? 9.5,
    item.descriptionFontSize ?? 8.5,
  ]));
  const hasAnySize = hasAnyDocumentItemSize(items);
  const itemCount = items.length;
  const previewAnnexurePhotos = annexurePhotos.slice(0, 24);
  const annexurePageCount = Math.ceil(previewAnnexurePhotos.length / annexurePhotosPerPage);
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
  const pageLayoutKey = `${documentNumber}:${itemCount}:${itemLayoutSignature}:${itemTemplateId}:${tallyGSTStandard}:${hideTaxSummary}:${roundOff}:${shipToLabel}:${repeatPartyOnAllPages}:${flattenPageOneOnlyFragmentsEnabled}:${showPageNumbers}:${annexurePageCount}:${letterheadSettings.contentScalePercent ?? 100}:${topMarginMm}:${continuationTopMarginMm}:${bottomMarginMm}:${letterheadSettings.letterheadLeftPaddingMm}:${letterheadSettings.letterheadRightPaddingMm}:${showCustomLetterheadSeal}`;
  const paginationIdentityKey = `${documentNumber}:${itemCount}:${itemLayoutSignature}:${itemTemplateId}:${tallyGSTStandard}:${hideTaxSummary}:${roundOff}:${shipToLabel}:${repeatPartyOnAllPages}:${flattenPageOneOnlyFragmentsEnabled}:${showPageNumbers}`;
  const [pagination, setPagination] = useState({
    identityKey: paginationIdentityKey,
    pageSizes: [itemCount],
    separateSummaryPage: false,
    sectionPageIndexes: [] as number[],
  });
  const [previewScale, setPreviewScale] = useState(1);
  const [measurementEnabled, setMeasurementEnabled] = useState(false);
  const onPageCountChangeRef = useRef(onPageCountChange);
  onPageCountChangeRef.current = onPageCountChange;
  const pageSizes = [...pagination.pageSizes];
  if (pageSizes.length === 0) pageSizes.push(0);
  const renderedItemCount = pageSizes.reduce((total, size) => total + size, 0);
  if (renderedItemCount < itemCount) {
    pageSizes[pageSizes.length - 1] += itemCount - renderedItemCount;
  } else if (renderedItemCount > itemCount) {
    let excessItems = renderedItemCount - itemCount;
    for (let index = pageSizes.length - 1; index >= 0 && excessItems > 0; index -= 1) {
      const removedItems = Math.min(pageSizes[index], excessItems);
      pageSizes[index] -= removedItems;
      excessItems -= removedItems;
    }
    while (pageSizes.length > 1 && pageSizes[pageSizes.length - 1] === 0) pageSizes.pop();
  }
  if (itemCount === 0) pageSizes.splice(0, pageSizes.length, 0);
  const separateSummaryPage = pagination.separateSummaryPage;
  const trailingSectionCount = (afterTable.length > 0 ? 1 : 0)
    + (repeatedSummaryChild ? 1 : 0)
    + (repeatedFooterChild ? 1 : 0);
  const sectionPageIndexes = pagination.sectionPageIndexes.length === trailingSectionCount
    ? pagination.sectionPageIndexes
    : Array.from({ length: trailingSectionCount }, () => pageSizes.length - 1);
  const pageCount = Math.max(
    pageSizes.length + (separateSummaryPage ? 1 : 0),
    sectionPageIndexes.reduce((count, pageIndex) => Math.max(count, pageIndex + 1), 0),
  );
  const displayPageCount = pageCount + annexurePageCount;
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
  const measurementRootRef = useRef<HTMLDivElement>(null);
  const contentAreaRefs = useRef<Array<HTMLDivElement | null>>([]);
  const pageFrameRefs = useRef<Array<HTMLDivElement | null>>([]);
  const previewRootRef = useRef<HTMLDivElement>(null);
  const scheduleMeasurementRef = useRef<(() => void) | null>(null);
  const measurementVersionRef = useRef(0);
  const lastReportedPaginationRef = useRef("");
  const forcedMeasurementReportedRef = useRef(false);
  const pendingPrintPreparationRef = useRef<(() => void) | null>(null);
  const paperStyle: React.CSSProperties & { "--document-letterhead-image"?: string } = {
    ...style,
    "--document-letterhead-image": letterheadImage ? `url("${letterheadImage}")` : undefined,
  };

  const applyCalibrationStyles = useCallback((settings: DocumentLetterheadSettings) => {
    const root = previewRootRef.current;
    if (!root) return;
    const scale = calibratedTableScale(settings.contentScalePercent);
    root.querySelectorAll<HTMLElement>("[data-doc-density-root]").forEach((element) => {
      const pageIndex = Number(element.dataset.documentPageIndex ?? 0);
      const pageTopMarginMm = pageIndex === 0 || !customLetterheadOverlay
        ? settings.letterheadTopMarginMm
        : settings.continuationTopMarginMm ?? Math.max(settings.letterheadTopMarginMm, 44);
      element.style.zoom = String(scale);
      element.style.setProperty("--doc-scale", String(scale));
      element.style.setProperty("--doc-density", "1");
      element.style.setProperty("--doc-left-padding-mm", "0mm");
      element.style.setProperty("--doc-right-padding-mm", "0mm");
      element.style.setProperty("--doc-top-margin-mm", `${pageTopMarginMm}mm`);
      element.style.setProperty("--doc-bottom-margin-mm", `${settings.letterheadBottomMarginMm}mm`);
      const headerBackground = normalizeTableHeaderBgColor(settings.tableHeaderBgColor);
      element.style.setProperty("--doc-table-header-bg", headerBackground);
      element.style.setProperty(
        "--doc-table-header-text",
        normalizeTableHeaderTextColor(settings.tableHeaderTextColor, headerBackground),
      );
      element.style.setProperty("--doc-text-color", normalizeDocumentTextColor(settings.documentTextColor));
      element.style.setProperty(
        "--doc-party-name-color",
        isDocumentColor(settings.partyNameColor)
          ? settings.partyNameColor
          : "var(--doc-text-color, #000000)",
      );
    });
    contentAreaRefs.current.forEach((element, index) => {
      if (!element) return;
      const pageTopMarginMm = index === 0 || !customLetterheadOverlay
        ? settings.letterheadTopMarginMm
        : settings.continuationTopMarginMm ?? Math.max(settings.letterheadTopMarginMm, 44);
      element.style.paddingTop = `${pageTopMarginMm}mm`;
      element.style.paddingBottom = `${settings.letterheadBottomMarginMm}mm`;
      element.style.paddingLeft = `${settings.letterheadLeftPaddingMm}mm`;
      element.style.paddingRight = `${settings.letterheadRightPaddingMm}mm`;
    });
    if (measurementRootRef.current) {
      measurementRootRef.current.style.paddingTop = `${settings.letterheadTopMarginMm}mm`;
      measurementRootRef.current.style.paddingBottom = `${settings.letterheadBottomMarginMm}mm`;
      measurementRootRef.current.style.paddingLeft = `${settings.letterheadLeftPaddingMm}mm`;
      measurementRootRef.current.style.paddingRight = `${settings.letterheadRightPaddingMm}mm`;
    }
    pageFrameRefs.current.forEach((element) => {
      if (!element) return;
      element.style.top = `${settings.letterheadTopMarginMm}mm`;
      element.style.bottom = `${settings.letterheadBottomMarginMm}mm`;
    });
  }, [customLetterheadOverlay]);

  useEffect(() => {
    if (!calibrationApiRef) return;
    const api: DocumentPreviewCalibrationApi = {
      updateSettings: applyCalibrationStyles,
      updateLetterheadImage: (image) => {
        const root = previewRootRef.current;
        if (!root) return;
        root.style.setProperty("--document-letterhead-image", image ? `url("${image}")` : "none");
      },
      requestMeasurement: () => {
        if (typeof window === "undefined") return;
        forcedMeasurementReportedRef.current = false;
        if (!measurementEnabled) {
          setMeasurementEnabled(true);
          return;
        }
        scheduleMeasurementRef.current?.();
      },
    };
    calibrationApiRef.current = api;
    return () => {
      if (calibrationApiRef.current === api) calibrationApiRef.current = null;
    };
  }, [applyCalibrationStyles, calibrationApiRef, measurementEnabled, showCustomLetterheadSeal]);

  useEffect(() => {
    const updateScale = () => {
      const pageWidthPx = 210 * 96 / 25.4;
      const availableWidthPx = Math.max(1, window.innerWidth - 24);
      const mobile = window.innerWidth < 768;
      setPreviewScale(mobile ? Math.min(1, availableWidthPx / pageWidthPx) : 1);
      setMeasurementEnabled(!mobile || pendingPrintPreparationRef.current !== null || forcePaginationMeasurement);
    };
    updateScale();
    window.addEventListener("resize", updateScale);
    return () => window.removeEventListener("resize", updateScale);
  }, [forcePaginationMeasurement]);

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
      if (window.innerWidth < 768) setMeasurementEnabled(forcePaginationMeasurement);
    };
    previewRoot.addEventListener("document-preview-prepare-print", prepareForPrint);
    previewRoot.addEventListener("document-preview-print-copy-created", releasePrintMeasurement);
    return () => {
      previewRoot.removeEventListener("document-preview-prepare-print", prepareForPrint);
      previewRoot.removeEventListener("document-preview-print-copy-created", releasePrintMeasurement);
    };
  }, [forcePaginationMeasurement]);

  useLayoutEffect(() => {
    if (!measurementEnabled) return;
    let active = true;
    let measurementTimer: number | undefined;
    let measurementFrame: number | undefined;
    const measure = () => {
      if (!active || !itemTable || isDraggingCalibrationRef?.current) return;
      const pageAvailableHeights = contentAreaRefs.current
        .slice(0, pageCount)
        .map((element, index) => {
          const pageTopMarginMm = index === 0 ? topMarginMm : continuationTopMarginMm;
          return availablePrintablePageHeight(element, pageTopMarginMm, bottomMarginMm);
        });
      const firstPageAvailableHeight = pageAvailableHeights[0] ?? 0;
      const continuationPageAvailableHeight = pageAvailableHeights[1] ?? firstPageAvailableHeight;
      const finalPageAvailableHeight = pageAvailableHeights[pageAvailableHeights.length - 1] ?? firstPageAvailableHeight;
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
      const nextSectionPageIndexes: number[] = [];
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
        if (current.identityKey === paginationIdentityKey && samePageSizes
          && current.separateSummaryPage === nextSeparateSummaryPage
          && sameSectionPageIndexes) return current;
        return {
          identityKey: paginationIdentityKey,
          pageSizes: nextPageSizes,
          separateSummaryPage: nextSeparateSummaryPage,
          sectionPageIndexes: nextSectionPageIndexes,
        };
      });
      const measuredPageCount = Math.max(
        nextPageSizes.length + (nextSeparateSummaryPage ? 1 : 0),
        nextSectionPageIndexes.reduce((count, pageIndex) => Math.max(count, pageIndex + 1), 0),
      );
      const reportSignature = `${pageLayoutKey}:${measuredPageCount}`;
      if (lastReportedPaginationRef.current !== reportSignature
        || (forcePaginationMeasurement && !forcedMeasurementReportedRef.current)) {
        lastReportedPaginationRef.current = reportSignature;
        forcedMeasurementReportedRef.current = forcePaginationMeasurement;
        measurementVersionRef.current += 1;
        onPageCountChangeRef.current?.(
          measuredPageCount + annexurePageCount,
          letterheadSettings.contentScalePercent ?? 100,
          100,
          measurementVersionRef.current,
        );
      }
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
      if (!active || isDraggingCalibrationRef?.current) return;
      if (measurementTimer !== undefined) window.clearTimeout(measurementTimer);
      if (measurementFrame !== undefined) window.cancelAnimationFrame(measurementFrame);
      measurementTimer = window.setTimeout(() => {
        measurementFrame = window.requestAnimationFrame(() => {
          measurementFrame = undefined;
          measure();
        });
      }, 220);
    };
    scheduleMeasurementRef.current = scheduleMeasure;
    if (typeof ResizeObserver === "undefined") {
      scheduleMeasure();
      return () => {
        active = false;
        if (scheduleMeasurementRef.current === scheduleMeasure) scheduleMeasurementRef.current = null;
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
      if (scheduleMeasurementRef.current === scheduleMeasure) scheduleMeasurementRef.current = null;
      if (measurementTimer !== undefined) window.clearTimeout(measurementTimer);
      if (measurementFrame !== undefined) window.cancelAnimationFrame(measurementFrame);
      window.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [afterTable.length, annexurePageCount, bottomMarginMm, continuationTopMarginMm, customLetterheadOverlay, itemCount, itemTable, letterheadSettings.contentScalePercent, measurementEnabled, pageCount, paginationIdentityKey, pageLayoutKey, repeatedFooterChild, repeatedSummaryChild, showCustomLetterheadSeal, showPageNumbers, tableScale, tallyGSTStandard, topMarginMm, isDraggingCalibrationRef]);

  return (
    <div
      data-preview-mobile-scale-wrapper
      className="shrink-0"
      style={{
        width: `${210 * previewScale}mm`,
        height: `${(displayPageCount * 297 * 96 / 25.4 + Math.max(0, displayPageCount - 1) * 16) * previewScale}px`,
      }}
    >
    <div
      data-document-preview={kind}
      data-document-preview-number={documentNumber}
      data-document-measurement-state={measurementEnabled ? "ready" : "deferred"}
      data-document-design={itemTemplateId || undefined}
      ref={previewRootRef}
      className="flex w-[210mm] flex-col gap-4 print:gap-0"
      style={{
        ...paperStyle,
        ...({
          "--doc-font-full": fontSettings?.fullDocument ?? "Arial",
          "--doc-font-header": fontSettings?.header ?? "Arial",
          "--doc-font-bill-to": fontSettings?.billTo ?? "Arial",
          "--doc-font-ship-to": fontSettings?.shipTo ?? "Arial",
          "--doc-font-table": fontSettings?.table ?? "Arial",
          "--doc-font-totals-notes": fontSettings?.totalsNotes ?? "Arial",
        } as CSSProperties),
        transform: previewScale < 1 ? `scale(${previewScale})` : undefined,
        transformOrigin: "top left",
      }}
    >
      <style>{executiveDocumentDesignStyles}</style>
      <div
      aria-hidden="true"
      data-print-exclude
      className={`pointer-events-none invisible fixed left-[-10000px] top-0 w-[210mm] ${className ?? ""}`}
      style={{ ...style, width: "210mm" }}
      >
        <div
          ref={measurementRootRef}
          data-doc-density-root
          data-document-design={itemTemplateId || undefined}
          className="box-border w-full max-w-full"
          style={{
            ...contentDensityStyle,
            paddingTop: `${topMarginMm}mm`,
            paddingBottom: `${bottomMarginMm}mm`,
            paddingLeft: `${letterheadSettings.letterheadLeftPaddingMm}mm`,
            paddingRight: `${letterheadSettings.letterheadRightPaddingMm}mm`,
          }}
        >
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
      </div>
      {Array.from({ length: pageCount }, (_, pageIndex) => {
        const pageItemCount = pageSizes[pageIndex] ?? 0;
        const hasItemTable = Boolean(itemTable)
          && pageIndex < pageSizes.length
          && (itemCount === 0 ? pageIndex === 0 : pageItemCount > 0);
        const pageItemStart = pageSizes.slice(0, pageIndex).reduce((total, count) => total + count, 0);
        const pageItems = hasItemTable ? items.slice(pageItemStart, pageItemStart + pageItemCount) : [];
        const isFirstPage = pageIndex === 0;
        const isLastPage = pageIndex === pageCount - 1;
        const pageTopMarginMm = isFirstPage ? topMarginMm : continuationTopMarginMm;
        const pageContentDensityStyle: typeof contentDensityStyle = {
          ...contentDensityStyle,
          "--doc-top-margin-mm": `${pageTopMarginMm}mm`,
        };
        const contentAreaStyle: React.CSSProperties & { "--document-content-area-bottom"?: string } = {
          top: "0mm",
          bottom: "0mm",
          paddingTop: `${pageTopMarginMm}mm`,
          paddingBottom: `${bottomMarginMm}mm`,
          paddingLeft: `${letterheadSettings.letterheadLeftPaddingMm}mm`,
          paddingRight: `${letterheadSettings.letterheadRightPaddingMm}mm`,
          boxSizing: "border-box",
        };
        if (tallyGSTStandard) {
          contentAreaStyle["--document-content-area-bottom"] = "0mm";
        }
        return (
          <div
            key={`${documentNumber}-page-${pageIndex + 1}`}
            data-document-preview-page
            data-document-design={itemTemplateId || undefined}
            className={`document-preview-page relative box-border h-[297mm] w-[210mm] shrink-0 overflow-hidden bg-white ${tallyGSTStandard ? "document-preview-page--tally-gst" : ""} ${className ?? ""}`}
            style={{
              ...style,
              width: "210mm",
              height: "297mm",
              backgroundImage: "var(--document-letterhead-image)",
              backgroundSize: "100% 297mm",
              backgroundRepeat: "no-repeat",
            }}
          >
            {tallyGSTStandard && (
              <div
                aria-hidden="true"
                data-document-page-frame
                ref={(element) => { pageFrameRefs.current[pageIndex] = element; }}
                className="absolute inset-x-[5mm] border border-slate-800"
                style={{
                  top: `${topMarginMm}mm`,
                  bottom: `${bottomMarginMm}mm`,
                }}
              />
            )}
            <div
              ref={(element) => { contentAreaRefs.current[pageIndex] = element; }}
              className="absolute inset-x-0 overflow-hidden"
              data-document-content-area={tallyGSTStandard || undefined}
              style={contentAreaStyle}
            >
              <div
                data-doc-density-root
                data-document-preview-content
                data-document-page-index={pageIndex}
                className={tallyGSTStandard ? "box-border flex h-full w-full max-w-full flex-col justify-start overflow-hidden" : "box-border h-full w-full max-w-full overflow-hidden"}
                style={pageContentDensityStyle}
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
                  <TallyGSTStandardContinuation
                    pageNumber={pageIndex + 1}
                    pageCount={displayPageCount}
                    showPageNumbers={showPageNumbers}
                  />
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
            {showPageNumbers && (!tallyGSTStandard || isLastPage) && (
              <div
                data-document-page-indicator
                className="absolute inset-x-0 mx-auto text-center text-[9px] leading-none text-slate-500"
                style={{ bottom: `${bottomMarginMm + 2}mm` }}
              >
                Page {pageIndex + 1} of {displayPageCount}
              </div>
            )}
          </div>
        );
      })}
      {Array.from({ length: annexurePageCount }, (_, pageIndex) => (
        <TallyGSTStandardAnnexurePage
          key={`${documentNumber}-annexure-${pageIndex}`}
          photos={previewAnnexurePhotos.slice(
            pageIndex * annexurePhotosPerPage,
            (pageIndex + 1) * annexurePhotosPerPage,
          )}
          documentKind={kind}
          documentNumber={annexureQuotationNumber || documentNumber}
          clientName={annexureClientName}
          pageNumber={pageIndex + 1}
          pageCount={annexurePageCount}
          letterheadImage={annexureLetterheadImage ?? letterheadSettings.letterheadImage}
          useLetterhead={useLetterheadOnAnnexure}
          letterheadSettings={annexureLetterheadSettings ?? letterheadSettings}
        />
      ))}
    </div>
    </div>
  );
}
