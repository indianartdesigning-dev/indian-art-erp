import type { QuotationTemplate } from "@/lib/quotation-templates";

const line = "h-1 rounded bg-slate-200";

export default function DocumentTemplateThumbnail({ template, title }: { template: QuotationTemplate; title: string }) {
  const accent = template.accent;
  const shortTitle = title.toUpperCase();

  if (template.layout === "tally-gst-standard") {
    return <div className="aspect-[210/297] overflow-hidden rounded border border-slate-400 bg-white p-2 text-[5px] leading-tight text-slate-800">
      <div className="flex items-center justify-between border-b border-slate-500 pb-1 font-bold"><span>{shortTitle}</span><span>Mob.: 98XXXXXXXX</span></div>
      <div className="grid grid-cols-2 border-x border-b border-slate-400">
        <div className="border-r border-slate-300 p-1.5"><div className="h-1.5 w-3/4 bg-slate-600" /><div className="mt-1 h-1 w-full bg-slate-200" /><div className="mt-1 h-1 w-4/5 bg-slate-200" /><div className="mt-2 h-1.5 w-1/2 bg-slate-500" /><div className="mt-1 h-1 w-full bg-slate-200" /><div className="mt-1 h-1 w-4/5 bg-slate-200" /></div>
        <div className="p-1.5"><div className="h-1 w-4/5 bg-slate-300" /><div className="mt-1 h-1 w-2/3 bg-slate-300" /><div className="mt-2 h-1.5 w-1/2 bg-slate-500" /><div className="mt-1 h-1 w-full bg-slate-200" /><div className="mt-1 h-1 w-3/4 bg-slate-200" /></div>
      </div>
      <div className="mt-2 grid grid-cols-5 border border-slate-400 bg-slate-100 p-1 font-bold"><span>S.NO.</span><span className="col-span-2">ITEMS</span><span>SQ.FT / QTY</span><span className="text-right">AMOUNT</span></div>
      <div className="space-y-1 px-1 pt-1"><div className={line} /><div className={line} /><div className={line} /></div>
      <div className="ml-auto mt-2 w-3/5 space-y-1 border-y border-slate-300 py-1"><div className={line} /><div className="h-1.5 rounded bg-slate-500" /></div>
      <div className="mt-2 space-y-1 border border-slate-300 p-1"><div className="h-1 w-1/3 bg-slate-500" /><div className="grid grid-cols-2 gap-1"><span className={line} /><span className={line} /><span className={line} /><span className={line} /></div></div>
      <div className="mt-2 flex justify-between border-t border-slate-300 pt-1"><div className="w-1/2 space-y-1"><div className={line} /><div className={line} /></div><div className="h-5 w-1/4 border border-slate-300" /></div>
    </div>;
  }

  if (template.layout === "tally-classic") {
    return <div className="aspect-[210/297] overflow-hidden rounded border border-slate-200 bg-white p-2 text-[6px] text-slate-800">
      <div className="flex items-start justify-between border-b border-slate-200 pb-2">
        <div className="w-1/2"><div className="h-1.5 w-4/5 rounded bg-slate-600" /><div className="mt-1 h-1 w-full bg-slate-200" /><div className="mt-1 h-1 w-2/3 bg-slate-200" /></div>
        <div className="w-1/3 text-right"><div className="mb-1 text-[5px] font-semibold" style={{ color: accent }}>{shortTitle}</div><div className="ml-auto h-1 w-2/3 bg-slate-200" /><div className="ml-auto mt-1 h-1 w-1/2 bg-slate-200" /></div>
      </div>
      <div className="mt-2 grid grid-cols-3 gap-1">{[0, 1, 2].map((cell) => <div key={cell} className="h-8 border-b border-slate-200 bg-slate-50 p-1"><div className="h-1 w-3/4 rounded" style={{ backgroundColor: accent }} /><div className="mt-1 h-1 w-full bg-slate-200" /><div className="mt-1 h-1 w-2/3 bg-slate-200" /></div>)}</div>
      <div className="mt-2 overflow-hidden rounded-sm">
        <div className="grid grid-cols-4 gap-px p-1 text-white" style={{ backgroundColor: accent }}><span className="col-span-2">PARTICULARS</span><span>QTY</span><span className="text-right">AMOUNT</span></div>
        <div className="space-y-1 p-1"><div className={line} /><div className={line} /><div className={line} /></div>
      </div>
      <div className="ml-auto mt-2 w-2/5 border-t-2 pt-1 text-right" style={{ borderColor: accent }}><div className="ml-auto h-1 w-3/4 bg-slate-200" /><div className="ml-auto mt-1 h-1.5 w-full rounded" style={{ backgroundColor: accent }} /></div>
    </div>;
  }

  if (template.layout === "indian-business") {
    return <div className="aspect-[1.45/1] overflow-hidden rounded border border-slate-200 bg-white p-2">
      <div className="grid h-1 grid-cols-3"><span className="bg-orange-500" /><span className="bg-slate-100" /><span className="bg-emerald-700" /></div>
      <div className="py-2 text-center"><div className="mx-auto h-1.5 w-2/5 rounded bg-slate-500" /><div className="mx-auto mt-1 h-1 w-1/2 rounded bg-slate-200" /><div className="mx-auto mt-1 h-1 w-1/3 rounded bg-slate-200" /></div>
      <div className="grid grid-cols-2 gap-1 border-y border-slate-200 py-1">{[0, 1].map((cell) => <span key={cell} className="h-4 border border-slate-200 bg-slate-50" />)}</div>
      <div className="mt-1 space-y-1"><div className="h-1 border-b border-slate-300" /><div className="h-1 border-b border-slate-200" /></div>
      <div className="ml-auto mt-1 h-2 w-1/3 rounded-sm" style={{ backgroundColor: accent }} />
    </div>;
  }

  if (template.layout === "modern") {
    return <div className="relative aspect-[1.45/1] overflow-hidden rounded border border-slate-200 bg-white p-2 pl-4">
      <span className="absolute inset-y-0 left-0 w-1" style={{ backgroundColor: accent }} />
      <div className="flex items-start justify-between"><div className="w-1/2"><div className="h-1.5 w-4/5 rounded bg-slate-500" /><div className="mt-1 h-1 w-full bg-slate-200" /></div><div className="w-1/4 border-b-2 pb-1 text-right" style={{ borderColor: accent }}><div className="h-1 w-full bg-slate-300" /></div></div>
      <div className="mt-3 grid grid-cols-2 gap-2"><div className="space-y-1"><div className={line} /><div className={line} /></div><div className="space-y-1"><div className={line} /><div className={line} /></div></div>
      <div className="mt-2 space-y-1 border-y border-slate-200 py-1"><div className={line} /><div className={line} /></div>
      <div className="ml-auto mt-2 h-2 w-1/3 border-t-2" style={{ borderColor: accent }} />
    </div>;
  }

  if (template.layout === "premium-dark") {
    return <div className="aspect-[1.45/1] overflow-hidden rounded border border-slate-700 bg-white p-2">
      <div className="rounded-sm p-2" style={{ backgroundColor: accent }}>
        <div className="flex justify-between"><div className="h-1.5 w-1/2 rounded bg-white/70" /><div className="h-1 w-1/4 rounded" style={{ backgroundColor: template.accentText }} /></div>
        <div className="mt-2 h-1 w-2/3 rounded bg-white/30" /><div className="mt-1 h-1 w-1/2 rounded bg-white/30" />
      </div>
      <div className="mt-2 grid grid-cols-2 gap-1"><span className="h-4 rounded border border-slate-200" /><span className="h-4 rounded border border-slate-200" /></div>
      <div className="mt-1 space-y-1"><div className={line} /><div className={line} /></div>
      <div className="ml-auto mt-1 h-3 w-2/5 rounded-sm" style={{ backgroundColor: accent }} />
    </div>;
  }

  if (template.layout === "minimal") {
    return <div className="aspect-[1.45/1] overflow-hidden rounded border border-slate-200 bg-white p-3">
      <div className="flex justify-between"><div className="h-1.5 w-2/5 rounded bg-slate-500" /><div className="h-1 w-1/4 rounded bg-slate-200" /></div>
      <div className="mt-4 h-px bg-slate-300" />
      <div className="mt-2 grid grid-cols-2 gap-3"><div className="space-y-1"><div className={line} /><div className={line} /></div><div className="space-y-1"><div className={line} /><div className={line} /></div></div>
      <div className="mt-3 space-y-2"><div className="h-px bg-slate-200" /><div className="h-px bg-slate-200" /></div>
      <div className="ml-auto mt-3 h-1 w-1/3" style={{ backgroundColor: accent }} />
    </div>;
  }

  if (template.layout === "bold-header") {
    return <div className="aspect-[1.45/1] overflow-hidden rounded border border-slate-200 bg-white">
      <div className="flex h-9 items-center justify-between px-2" style={{ backgroundColor: accent }}><div className="h-1.5 w-1/3 rounded bg-white" /><div className="h-2 w-1/4 rounded bg-white/70" /></div>
      <div className="grid grid-cols-2 gap-2 p-2"><div className="space-y-1"><div className="h-1 w-1/2 rounded bg-slate-400" /><div className={line} /></div><div className="space-y-1"><div className="h-1 w-1/2 rounded bg-slate-400" /><div className={line} /></div></div>
      <div className="mx-2 space-y-1 border-y-2 py-1" style={{ borderColor: accent }}><div className={line} /><div className={line} /></div>
      <div className="ml-auto mr-2 mt-2 h-3 w-2/5" style={{ backgroundColor: accent }} />
    </div>;
  }

  if (template.layout === "elegant-gold") {
    return <div className="aspect-[1.45/1] overflow-hidden rounded border p-2 text-center" style={{ borderColor: accent, fontFamily: "Georgia, serif" }}>
      <div className="mx-auto h-1 w-1/4 rounded" style={{ backgroundColor: accent }} /><div className="mx-auto mt-1 h-1.5 w-1/2 rounded bg-slate-500" />
      <div className="mx-auto mt-1 h-1 w-1/3 rounded bg-slate-200" /><div className="mt-2 border-y py-1" style={{ borderColor: accent }}><div className="mx-auto h-1 w-1/3 rounded bg-slate-400" /></div>
      <div className="mt-2 grid grid-cols-2 gap-2 text-left"><div className="h-5 border border-slate-200" /><div className="h-5 border border-slate-200" /></div>
      <div className="mt-2 space-y-1"><div className={line} /><div className={line} /></div>
    </div>;
  }

  if (template.layout === "simple-gst") {
    return <div className="aspect-[1.45/1] overflow-hidden rounded border-2 border-slate-300 bg-white p-2">
      <div className="flex justify-between border-b-2 pb-1" style={{ borderColor: accent }}><div className="h-1.5 w-2/5 rounded bg-slate-500" /><div className="h-1.5 w-1/4 rounded" style={{ backgroundColor: accent }} /></div>
      <div className="mt-2 grid grid-cols-3 gap-1">{[0, 1, 2].map((cell) => <span key={cell} className="h-4 border border-slate-300 bg-slate-50" />)}</div>
      <div className="mt-2 space-y-1"><div className="h-2 border border-slate-300" /><div className="h-2 border border-slate-300" /></div>
      <div className="mt-2 grid grid-cols-2 gap-1"><span className="h-3 border border-slate-300" /><span className="h-3 border border-slate-300" /></div>
    </div>;
  }

  return <div className="aspect-[1.45/1] overflow-hidden rounded border border-slate-200 bg-white p-2">
    <div className="flex h-7 items-center justify-between px-2" style={{ backgroundColor: accent }}><span className="h-1.5 w-1/3 rounded bg-white/80" /><span className="h-1 w-1/4 rounded bg-white/80" /></div>
    <div className="grid grid-cols-2 gap-2 py-2"><div className="h-5 rounded border border-slate-200 bg-slate-50" /><div className="h-5 rounded border border-slate-200 bg-slate-50" /></div>
    <div className="space-y-1 border-y border-slate-300 py-1"><div className={line} /><div className={line} /></div>
    <div className="ml-auto mt-2 h-3 w-2/5 rounded-sm" style={{ backgroundColor: accent }} />
  </div>;
}
