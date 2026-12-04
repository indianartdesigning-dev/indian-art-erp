"use client";

import { useEffect, useRef } from "react";
import { renderProductDescriptionHtml, sanitizeProductDescriptionHtml } from "@/lib/product-description";

const toolbarButtonClass = "rounded border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100";

export function ItemDescriptionEditor({
  value,
  onChange,
  focusRequest = 0,
}: {
  value: string;
  onChange: (value: string) => void;
  focusRequest?: number;
}) {
  const editorRef = useRef<HTMLDivElement>(null);
  const lastFocusRequest = useRef(focusRequest);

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
      <div className="flex items-center gap-1 border-b border-slate-200 bg-slate-50 p-1.5">
        <button type="button" aria-label="Bold" title="Bold" onMouseDown={(event) => event.preventDefault()} onClick={() => runCommand("bold")} className={`${toolbarButtonClass} font-bold`}>B</button>
        <button type="button" aria-label="Normal" title="Normal" onMouseDown={(event) => event.preventDefault()} onClick={() => runCommand("removeFormat")} className={toolbarButtonClass}>Normal</button>
        <button type="button" aria-label="Bullets" title="Bullets" onMouseDown={(event) => event.preventDefault()} onClick={() => runCommand("insertUnorderedList")} className={toolbarButtonClass}>• Bullets</button>
      </div>
      <div className="relative">
        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-label="Item description"
          aria-multiline="true"
          onInput={updateValue}
          onPaste={(event) => {
            event.preventDefault();
            document.execCommand("insertText", false, event.clipboardData.getData("text/plain"));
            updateValue();
          }}
          className="min-h-16 whitespace-pre-wrap break-words px-2.5 py-2 text-xs leading-5 text-slate-700 outline-none [&_strong]:font-semibold [&_b]:font-semibold [&_strong]:text-slate-900 [&_b]:text-slate-900 [&_ul]:list-outside [&_ul]:list-disc [&_ul]:pl-4 [&_ol]:list-outside [&_ol]:list-decimal [&_ol]:pl-4"
        />
        {isEmpty && <span aria-hidden="true" className="pointer-events-none absolute left-2.5 top-2 text-xs text-slate-400">Add item specifications...</span>}
      </div>
    </div>
  );
}
