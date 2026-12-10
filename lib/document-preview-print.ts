import { sanitizeProductDescriptionHtml } from "@/lib/product-description";

type DocumentPreviewKind = "invoice" | "quotation";

export type DocumentPrintCallbacks = {
  onAfterPrint: () => void;
  onError: (error: Error) => void;
};

const printStyles = `
  @page {
    size: A4;
    margin: 0;
  }

  html,
  body {
    width: 210mm !important;
    height: auto !important;
    max-height: none !important;
    margin: 0 !important;
    padding: 0 !important;
    overflow: visible !important;
  }

  body {
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  *,
  *::before,
  *::after {
    box-sizing: border-box !important;
  }

  [data-document-print-root] {
    width: 210mm !important;
    max-width: 210mm !important;
    height: auto !important;
    max-height: none !important;
    margin: 0 !important;
    overflow: visible !important;
    border-radius: 0 !important;
    box-shadow: none !important;
    display: block !important;
    transform: none !important;
    break-after: avoid;
    page-break-after: avoid;
  }

  [data-document-print-root] .document-preview-page {
    width: 210mm !important;
    height: 297mm !important;
    max-height: 297mm !important;
    margin: 0 !important;
    overflow: hidden !important;
    break-after: page;
    page-break-after: always;
  }

  [data-document-print-root] .document-preview-page:last-child {
    break-after: auto;
    page-break-after: auto;
  }

  [data-document-print-root] .overflow-x-auto,
  [data-document-print-root] .overflow-y-auto {
    overflow: visible !important;
  }

  [data-document-print-root] [class~="lg:grid-cols-2"] {
    grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
  }

  [data-document-print-root] [class~="lg:grid-cols-3"] {
    grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
  }

  [data-document-print-root] [data-print-exclude] {
    display: none !important;
  }

  [data-document-print-root] [data-product-description] {
    font-family: Helvetica, Arial, sans-serif !important;
  }

  [data-document-print-root] [data-product-description] strong,
  [data-document-print-root] [data-product-description] b {
    font-weight: 700 !important;
  }

  @media print {
    html,
    body {
      width: 210mm !important;
      height: auto !important;
      max-height: none !important;
      margin: 0 !important;
      padding: 0 !important;
      overflow: visible !important;
    }

    [data-document-print-root] {
      width: 210mm !important;
      height: auto !important;
      max-height: none !important;
      overflow: visible !important;
      transform: none !important;
    }

    [data-document-print-root] .document-preview-page {
      width: 210mm !important;
      height: 296mm !important;
      max-height: 296mm !important;
      overflow: hidden !important;
    }

    [data-document-print-root] .document-preview-page--tally-gst {
      height: 297mm !important;
      max-height: 297mm !important;
    }

    [data-document-print-root] [data-document-content-area] {
      bottom: var(--document-content-area-bottom) !important;
    }

    [data-document-print-root] table {
      width: 100%;
      break-inside: auto;
    }

    [data-document-print-root] thead {
      display: table-header-group;
    }

    [data-document-print-root] tr {
      break-inside: avoid;
    }
  }
`;

export function printDocumentPreview(
  kind: DocumentPreviewKind,
  documentNumber: string,
  productDescriptions: Array<string | undefined>,
  filename?: string,
  targetWindow?: Window,
  callbacks?: DocumentPrintCallbacks,
) {
  const preview = Array.from(document.querySelectorAll<HTMLElement>("[data-document-preview]"))
    .find((element) => element.dataset.documentPreview === kind
      && element.dataset.documentPreviewNumber === documentNumber);

  if (!preview) {
    throw new Error(`The open ${kind} preview for ${documentNumber} could not be found.`);
  }

  const printWindow = targetWindow ?? window.open("", "_blank");
  if (!printWindow || printWindow.closed) {
    throw new Error("The print window was blocked. Allow pop-ups and try again.");
  }

  const printDocument = printWindow.document;
  printDocument.head.replaceChildren();
  printDocument.body.replaceChildren();
  printDocument.documentElement.lang = document.documentElement.lang;
  printDocument.title = filename ?? `${documentNumber}.pdf`;

  const base = printDocument.createElement("base");
  base.href = `${window.location.origin}/`;
  printDocument.head.appendChild(base);

  const stylesheetPromises = Array.from(document.head.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'))
    .map((source) => {
      const stylesheet = printDocument.importNode(source, true) as HTMLLinkElement;
      const loaded = new Promise<void>((resolve, reject) => {
        stylesheet.addEventListener("load", () => resolve(), { once: true });
        stylesheet.addEventListener("error", () => reject(new Error(`Stylesheet failed to load: ${stylesheet.href}`)), { once: true });
      });
      printDocument.head.appendChild(stylesheet);
      return loaded;
    });

  document.head.querySelectorAll("style").forEach((source) => {
    printDocument.head.appendChild(printDocument.importNode(source, true));
  });

  const printStyleElement = printDocument.createElement("style");
  printStyleElement.textContent = printStyles;
  printDocument.head.appendChild(printStyleElement);

  const preparePrint = async () => {
    if (preview.dataset.documentMeasurementState === "deferred") {
      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(
          new Error("The mobile document preview could not finish pagination for printing."),
        ), 15000);
        preview.dispatchEvent(new CustomEvent("document-preview-prepare-print", {
          detail: {
            resolve: () => {
              window.clearTimeout(timeout);
              resolve();
            },
          },
        }));
      });
    }

    const printRoot = preview.cloneNode(true) as HTMLElement;
    preview.dispatchEvent(new Event("document-preview-print-copy-created"));
    printRoot.dataset.documentPrintRoot = "";
    printRoot.querySelectorAll("[data-print-exclude]").forEach((element) => element.remove());
    const descriptionElements = Array.from(printRoot.querySelectorAll<HTMLElement>("[data-product-description]"));
    if (descriptionElements.length > 0) {
      if (descriptionElements.length !== productDescriptions.length) {
        throw new Error(`The ${kind} preview descriptions do not match document ${documentNumber}.`);
      }
      descriptionElements.forEach((element, index) => {
        element.innerHTML = sanitizeProductDescriptionHtml(productDescriptions[index]);
      });
    }
    printDocument.body.appendChild(printRoot);

    const imagePromises = Array.from(printRoot.querySelectorAll("img")).map((image) => image.decode());
    await Promise.all(stylesheetPromises);
    await Promise.all([printDocument.fonts.ready, ...imagePromises]);
    if (callbacks) {
      printWindow.addEventListener("afterprint", callbacks.onAfterPrint, { once: true });
    }
    printWindow.focus();
    printWindow.print();
  };
  void preparePrint().catch((error: unknown) => {
    console.error("The document preview could not be prepared for printing.", error);
    preview.dispatchEvent(new Event("document-preview-print-copy-created"));
    callbacks?.onError(error instanceof Error ? error : new Error("The document preview could not be prepared for printing."));
    const message = printDocument.createElement("p");
    message.textContent = "The preview could not be prepared for printing. Close this window and try again.";
    printDocument.body.prepend(message);
  });
}
