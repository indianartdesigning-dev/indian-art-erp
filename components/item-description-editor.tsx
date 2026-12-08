"use client";

import { useEffect, useRef } from "react";
import { renderProductDescriptionHtml, sanitizeProductDescriptionHtml } from "@/lib/product-description";

const toolbarButtonClass = "rounded border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100";

function formatFontSize(size: number) {
  return `${size}pt`;
}

export function ItemDescriptionEditor({
  value,
  onChange,
  descriptionFontSize = 8.5,
  onDescriptionFontSizeChange,
  focusRequest = 0,
  fontSizeMin = 6.5,
  fontSizeMax = 14,
  editorLabel = "Item description",
  placeholder = "Add item specifications...",
}: {
  value: string;
  onChange: (value: string) => void;
  descriptionFontSize?: number;
  onDescriptionFontSizeChange: (fontSize: number) => void;
  focusRequest?: number;
  fontSizeMin?: number;
  fontSizeMax?: number;
  editorLabel?: string;
  placeholder?: string;
}) {
  const editorRef = useRef<HTMLDivElement>(null);
  const lastFocusRequest = useRef(focusRequest);
  const savedRangeRef = useRef<Range | null>(null);
  const fontSizeOptions = Array.from(
    { length: Math.floor((fontSizeMax - fontSizeMin) * 2) + 1 },
    (_, index) => fontSizeMin + index * 0.5,
  );

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const nextHtml = renderProductDescriptionHtml(value);
    if (renderProductDescriptionHtml(editor.innerHTML) !== nextHtml) editor.innerHTML = nextHtml;
  }, [value]);

  useEffect(() => {
    if (focusRequest === lastFocusRequest.current) return;
    lastFocusRequest.current = focusRequest;
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }, [focusRequest]);

  const updateValue = () => {
    if (editorRef.current) onChange(sanitizeProductDescriptionHtml(editorRef.current.innerHTML));
  };

  const rememberSelection = () => {
    const editor = editorRef.current;
    const selection = window.getSelection();
    if (!editor || !selection?.rangeCount) return;
    const range = selection.getRangeAt(0);
    if (editor.contains(range.commonAncestorContainer)) savedRangeRef.current = range.cloneRange();
  };

  const applyFontSize = (requestedSize: number) => {
    const editor = editorRef.current;
    if (!editor) return;
    const fontSize = Math.min(fontSizeMax, Math.max(fontSizeMin, Math.round(requestedSize * 2) / 2));
    const selection = window.getSelection();
    const currentRange = selection?.rangeCount ? selection.getRangeAt(0) : null;
    const savedRange = savedRangeRef.current && editor.contains(savedRangeRef.current.commonAncestorContainer)
      ? savedRangeRef.current
      : null;
    const range = currentRange && editor.contains(currentRange.commonAncestorContainer) && !currentRange.collapsed
      ? currentRange
      : savedRange ?? (currentRange && editor.contains(currentRange.commonAncestorContainer) ? currentRange : null);

    if (range && !range.collapsed) {
      selection?.removeAllRanges();
      selection?.addRange(range);
      const span = document.createElement("span");
      span.style.fontSize = formatFontSize(fontSize);
      span.append(range.extractContents());
      range.insertNode(span);
      const updatedRange = document.createRange();
      updatedRange.selectNodeContents(span);
      selection?.removeAllRanges();
      selection?.addRange(updatedRange);
      savedRangeRef.current = updatedRange.cloneRange();
      updateValue();
      return;
    }

    savedRangeRef.current = range?.cloneRange() ?? null;
    onDescriptionFontSizeChange(fontSize);
  };

  const runCommand = (command: "bold" | "removeFormat" | "insertUnorderedList") => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    const selection = window.getSelection();
    if (selection?.isCollapsed && selection.anchorNode && editor.contains(selection.anchorNode)) {
      const anchor = selection.anchorNode.nodeType === Node.ELEMENT_NODE
        ? selection.anchorNode as HTMLElement
        : selection.anchorNode.parentElement;
      const block = anchor?.closest("p, div, li");
      const range = document.createRange();
      range.selectNodeContents(block && editor.contains(block) ? block : editor);
      selection.removeAllRanges();
      selection.addRange(range);
    }
    document.execCommand(command, false);
    updateValue();
  };

  const isEmpty = !value.replace(/<[^>]*>/g, "").trim();

  return (
    <div className="overflow-hidden rounded-md border border-slate-300 bg-white focus-within:border-amber-500">
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 bg-slate-50 p-1.5">
        <button type="button" aria-label="Bold" title="Bold" onMouseDown={(event) => event.preventDefault()} onClick={() => runCommand("bold")} className={`${toolbarButtonClass} font-bold`}>B</button>
        <button type="button" aria-label="Normal" title="Normal" onMouseDown={(event) => event.preventDefault()} onClick={() => runCommand("removeFormat")} className={toolbarButtonClass}>Normal</button>
        <button type="button" aria-label="Bullets" title="Bullets" onMouseDown={(event) => event.preventDefault()} onClick={() => runCommand("insertUnorderedList")} className={toolbarButtonClass}>• Bullets</button>
        <span aria-hidden="true" className="mx-0.5 h-5 border-l border-slate-300" />
        <span className="sr-only">{editorLabel} font size</span>
        <button type="button" aria-label={`Decrease ${editorLabel.toLowerCase()} font size`} title={`Decrease ${editorLabel.toLowerCase()} font size`} onMouseDown={(event) => event.preventDefault()} onClick={() => applyFontSize(descriptionFontSize - 0.5)} className={`${toolbarButtonClass} px-1.5`}>A-</button>
        <select
          aria-label={`${editorLabel} font size`}
          title={`${editorLabel} font size`}
          value={descriptionFontSize}
          onMouseDown={rememberSelection}
          onChange={(event) => applyFontSize(Number(event.target.value))}
          className="h-7 rounded border border-slate-300 bg-white px-1 text-[10px] text-slate-700"
        >
          {fontSizeOptions.map((size) => <option key={size} value={size}>{formatFontSize(size)}</option>)}
        </select>
        <button type="button" aria-label={`Increase ${editorLabel.toLowerCase()} font size`} title={`Increase ${editorLabel.toLowerCase()} font size`} onMouseDown={(event) => event.preventDefault()} onClick={() => applyFontSize(descriptionFontSize + 0.5)} className={`${toolbarButtonClass} px-1.5`}>A+</button>
      </div>
      <div className="relative">
        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-label={editorLabel}
          aria-multiline="true"
          onInput={updateValue}
          onMouseUp={rememberSelection}
          onKeyUp={rememberSelection}
          onBlur={rememberSelection}
          onPaste={(event) => {
            event.preventDefault();
            document.execCommand("insertText", false, event.clipboardData.getData("text/plain"));
            updateValue();
          }}
          style={{ fontSize: formatFontSize(descriptionFontSize), lineHeight: 1.25 }}
          className="min-h-16 whitespace-pre-wrap break-words px-2.5 py-2 text-xs leading-5 text-slate-700 outline-none [&_strong]:font-semibold [&_b]:font-semibold [&_strong]:text-slate-900 [&_b]:text-slate-900 [&_ul]:list-outside [&_ul]:list-disc [&_ul]:pl-4 [&_ol]:list-outside [&_ol]:list-decimal [&_ol]:pl-4"
        />
        {isEmpty && <span aria-hidden="true" className="pointer-events-none absolute left-2.5 top-2 text-xs text-slate-400">{placeholder}</span>}
      </div>
    </div>
  );
}
