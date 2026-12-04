"use client";

import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { TextStyleKit } from "@tiptap/extension-text-style";
import Underline from "@tiptap/extension-underline";
import { useEffect } from "react";

const fontFamilies = ["Arial", "Times New Roman", "Courier New", "Georgia", "Verdana"];
const fontSizes = ["8pt", "10pt", "12pt", "14pt"];
const buttonClass = "rounded border border-slate-300 px-2 py-1 text-xs font-semibold hover:bg-slate-100 disabled:opacity-40";

export default function ProductDescriptionEditor({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  const editor = useEditor({
    extensions: [StarterKit.configure({ underline: false }), TextStyleKit, Underline],
    content: value,
    immediatelyRender: false,
    onUpdate: ({ editor: updatedEditor }) => onChange(updatedEditor.getText().trim() ? updatedEditor.getHTML() : ""),
    editorProps: {
      attributes: {
        class: "min-h-24 w-full px-3 py-2 text-sm outline-none",
        "aria-label": "Product description",
      },
    },
  });

  useEffect(() => {
    if (editor && editor.getHTML() !== value) editor.commands.setContent(value || "<p></p>");
  }, [editor, value]);

  if (!editor) {
    return <div className="min-h-24 rounded-lg border border-slate-300 bg-white" aria-label="Product description editor" />;
  }

  return (
    <div className="relative overflow-hidden rounded-lg border border-slate-300 bg-white focus-within:border-yellow-500">
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 bg-slate-50 p-2">
        <button type="button" aria-label="Bold" title="Bold" aria-pressed={editor.isActive("bold")} onClick={() => editor.chain().focus().toggleBold().run()} className={buttonClass}>B</button>
        <button type="button" aria-label="Italic" title="Italic" aria-pressed={editor.isActive("italic")} onClick={() => editor.chain().focus().toggleItalic().run()} className={`${buttonClass} italic`}>I</button>
        <button type="button" aria-label="Underline" title="Underline" aria-pressed={editor.isActive("underline")} onClick={() => editor.chain().focus().toggleUnderline().run()} className={`${buttonClass} underline`}>U</button>
        <select aria-label="Font family" title="Font family" defaultValue="" onChange={(event) => { if (event.target.value) editor.chain().focus().setFontFamily(event.target.value).run(); event.target.value = ""; }} className="rounded border border-slate-300 bg-white px-2 py-1 text-xs">
          <option value="" disabled>Font</option>
          {fontFamilies.map((font) => <option key={font} value={font}>{font}</option>)}
        </select>
        <select aria-label="Font size" title="Font size" defaultValue="" onChange={(event) => { if (event.target.value) editor.chain().focus().setFontSize(event.target.value).run(); event.target.value = ""; }} className="rounded border border-slate-300 bg-white px-2 py-1 text-xs">
          <option value="" disabled>Size</option>
          {fontSizes.map((size) => <option key={size} value={size}>{size}</option>)}
        </select>
        <label className="flex h-7 cursor-pointer items-center gap-1 rounded border border-slate-300 bg-white px-2 text-xs" title="Text color">
          Color
          <input type="color" aria-label="Text color" defaultValue="#000000" onChange={(event) => editor.chain().focus().setColor(event.target.value).run()} className="h-5 w-5 cursor-pointer border-0 p-0" />
        </label>
        <button type="button" aria-label="Bulleted list" title="Bulleted list" aria-pressed={editor.isActive("bulletList")} onClick={() => editor.chain().focus().toggleBulletList().run()} className={buttonClass}>• List</button>
        <button type="button" aria-label="Numbered list" title="Numbered list" aria-pressed={editor.isActive("orderedList")} onClick={() => editor.chain().focus().toggleOrderedList().run()} className={buttonClass}>1. List</button>
        <span className="mx-1 h-5 border-l border-slate-300" />
        <button type="button" aria-label="Undo" title="Undo" disabled={!editor.can().undo()} onClick={() => editor.chain().focus().undo().run()} className={buttonClass}>Undo</button>
        <button type="button" aria-label="Redo" title="Redo" disabled={!editor.can().redo()} onClick={() => editor.chain().focus().redo().run()} className={buttonClass}>Redo</button>
      </div>
      <EditorContent editor={editor} />
      {placeholder && !value.replace(/<[^>]*>/g, "").trim() && (
        <span aria-hidden="true" className="pointer-events-none absolute left-3 top-12 text-sm text-slate-400">{placeholder}</span>
      )}
    </div>
  );
}
