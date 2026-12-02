"use client";

import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import Image from "next/image";
import type { CompanyProfile } from "@/lib/company-types";
import { downloadAmcProposalPdf } from "@/lib/amc-proposal-pdf";
import {
  AMC_PROPOSAL_FACTORY_ADDRESS,
  AMC_PROPOSAL_OFFICES,
  buildAmcProposalPages,
  defaultGsbProposalValues,
  defaultLedProposalValues,
} from "@/lib/amc-proposal-templates";
import type {
  AmcProposal,
  AmcProposalTemplateId,
  GsbProposalValues,
  LedProposalValues,
  ProposalBlock,
} from "@/lib/types/amc-proposal";

type ProposalDraft =
  | { templateId: "gsb"; companyId: number; values: GsbProposalValues }
  | { templateId: "digital-led"; companyId: number; values: LedProposalValues };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function responseError(data: unknown, fallback: string) {
  return isRecord(data) && typeof data.error === "string" ? data.error : fallback;
}

function isProposal(value: unknown): value is AmcProposal {
  return isRecord(value)
    && typeof value.id === "string"
    && (value.templateId === "gsb" || value.templateId === "digital-led")
    && typeof value.companyId === "number"
    && isRecord(value.values)
    && typeof value.createdAt === "string"
    && typeof value.updatedAt === "string";
}

function clientNamesFrom(value: unknown) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const name = typeof entry.companyName === "string" && entry.companyName.trim()
      ? entry.companyName.trim()
      : typeof entry.name === "string" ? entry.name.trim() : "";
    return name ? [name] : [];
  }))].sort((a, b) => a.localeCompare(b));
}

function proposalTitle(proposal: AmcProposal) {
  return proposal.templateId === "gsb"
    ? `Glow Sign Board AMC · ${proposal.values.bankName}`
    : `Digital LED Screen AMC · ${proposal.values.bankName}`;
}

function proposalDateTimestamp(value: string) {
  const numericDate = value.trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (numericDate) {
    const day = Number(numericDate[1]);
    const month = Number(numericDate[2]);
    const year = Number(numericDate[3]);
    const timestamp = Date.UTC(year, month - 1, day);
    const parsed = new Date(timestamp);
    return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day
      ? timestamp
      : 0;
  }
  const namedDate = value.trim().match(/^(\d{1,2})[/-]([A-Za-z]{3,})[/-](\d{4})$/);
  const normalized = namedDate
    ? `${namedDate[2]} ${namedDate[1]}, ${namedDate[3]}`
    : value.trim();
  const timestamp = Date.parse(normalized);
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function proposalSortTimestamp(proposal: AmcProposal) {
  const updatedAt = Date.parse(proposal.updatedAt);
  const createdAt = Date.parse(proposal.createdAt);
  return Math.max(
    proposalDateTimestamp(proposal.values.date),
    Number.isFinite(updatedAt) ? updatedAt : 0,
    Number.isFinite(createdAt) ? createdAt : 0,
  );
}

function TextField({
  label,
  value,
  onChange,
  list,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  list?: string;
  placeholder?: string;
}) {
  return (
    <label className="block text-xs font-semibold text-slate-700">
      {label}
      <input
        required
        value={value}
        onChange={(event) => onChange(event.target.value)}
        list={list}
        placeholder={placeholder}
        className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-normal text-slate-900 outline-none focus:border-amber-600 focus:ring-2 focus:ring-amber-100"
      />
    </label>
  );
}

function ProposalHeader({ company, pageOne }: { company: CompanyProfile; pageOne: boolean }) {
  return (
    <header className="relative z-10 flex min-h-[62px] items-center justify-between gap-3 border-b-2 border-amber-500 pb-2">
      <div className="flex min-w-0 items-center gap-2">
        <div className="relative h-10 w-10 shrink-0" aria-hidden="true">
          <span className="absolute left-0 top-1 h-8 w-8 rounded-full bg-[#6a132a]" />
          <span className="absolute right-0 top-0 h-5 w-5 rounded-full border-2 border-white bg-[#b7893b]" />
        </div>
        {company.logo.startsWith("data:image/") ? (
          <Image src={company.logo} alt={`${company.companyName || "Indian Art"} logo`} width={96} height={40} unoptimized className="h-10 max-w-24 object-contain" />
        ) : (
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 border-[#6a132a] text-sm font-black text-[#6a132a]">IA</span>
        )}
        <div className="min-w-0">
          <h2 className="text-[10px] font-black leading-4 text-[#6a132a]">{company.companyName || "INDIAN ART"} — An ISO 9001:2015 Certified Company</h2>
        </div>
      </div>
      <div className="shrink-0 text-right">
        <p className="text-[10px] font-black tracking-wider text-amber-700">SINCE 1980</p>
        {pageOne && <p className="mt-1 max-w-44 text-[8px] font-semibold leading-3 text-slate-600">SIGNAGE | BRANDING | DIGITAL DISPLAY | ELECTRICAL WORKS</p>}
      </div>
    </header>
  );
}

function ProposalFooter({ company, issuerAddress }: { company: CompanyProfile; issuerAddress: string }) {
  return (
    <footer className="absolute bottom-0 left-0 right-0 z-10 border-t border-amber-500 pt-2 text-[8px] leading-3 text-slate-700">
      <p className="font-bold">{company.mobile || "+91 7869751702"} | {company.email || "indianart346@gmail.com"}</p>
      <p>Branch Office: {issuerAddress}</p>
      <p>Factory address: {AMC_PROPOSAL_FACTORY_ADDRESS}</p>
    </footer>
  );
}

function BlockView({ block }: { block: ProposalBlock }) {
  if (block.type === "title") {
    return <h3 className="my-2 whitespace-pre-line text-center text-[13px] font-black leading-5 text-[#6a132a]">{block.text}</h3>;
  }
  if (block.type === "section") {
    return <h4 className="mb-1 mt-2 border-b border-amber-200 pb-0.5 text-[10px] font-extrabold uppercase text-[#6a132a]">{block.text}</h4>;
  }
  if (block.type === "paragraph") {
    return <p className="my-1 whitespace-pre-line text-[9px] leading-[1.35] text-slate-800">{block.text}</p>;
  }
  if (block.type === "list") {
    const List = block.ordered ? "ol" : "ul";
    return (
      <List className={`${block.ordered ? "list-decimal" : "list-disc"} my-1 space-y-0.5 pl-4 text-[8.5px] leading-[1.3] text-slate-800`}>
        {block.items.map((item, index) => <li key={`${index}-${item.slice(0, 20)}`}>{item}</li>)}
      </List>
    );
  }
  if (block.type === "table") {
    return (
      <div className="my-1 overflow-hidden rounded-sm border border-slate-300">
        <table className="w-full table-fixed border-collapse text-left text-[8px] leading-[1.2] text-slate-800">
          <thead className="bg-[#6a132a] text-white">
            <tr>{block.headers.map((header) => <th key={header} className="border border-[#8e5060] px-1.5 py-1 font-bold">{header}</th>)}</tr>
          </thead>
          <tbody>
            {block.rows.map((row, rowIndex) => (
              <tr key={`${rowIndex}-${row[0]}`} className={rowIndex % 2 ? "bg-[#fbf8f6]" : "bg-white"}>
                {row.map((cell, cellIndex) => <td key={`${rowIndex}-${cellIndex}`} className="break-words border border-slate-300 px-1.5 py-1 align-top">{cell}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <div className="mt-4 max-w-[60%] text-[9px] leading-5 text-slate-800">
      {block.lines.map((line, index) => (
        <p key={`${index}-${line}`} className={line === "Stamp & Signature" ? "mt-5 border-t border-slate-400 pt-1" : "font-semibold"}>
          {line}
        </p>
      ))}
    </div>
  );
}

function ProposalDocument({
  proposal,
  company,
}: {
  proposal: AmcProposal;
  company: CompanyProfile;
}) {
  const pages = buildAmcProposalPages(proposal);
  return (
    <div className="amc-proposal-document">
      {pages.map((page, pageIndex) => (
        <article className="amc-proposal-sheet" key={`${proposal.id}-page-${pageIndex + 1}`}>
          <div className="amc-watermark" aria-hidden="true">INDIAN ART</div>
          <ProposalHeader company={company} pageOne={pageIndex === 0} />
          <main className={`amc-page-content relative z-10 ${pageIndex === 1 && proposal.templateId === "gsb" ? "amc-rate-page" : ""} ${pageIndex === 2 ? "amc-terms-page" : ""}`}>
            {page.blocks.map((block, index) => <BlockView key={`${pageIndex}-${index}`} block={block} />)}
          </main>
          <ProposalFooter company={company} issuerAddress={proposal.values.issuerAddress} />
        </article>
      ))}
    </div>
  );
}

function ProposalActions({
  onPreview,
  onDownload,
  onEdit,
  onDuplicate,
  onDelete,
  onPrint,
  onShare,
}: {
  onPreview: () => void;
  onDownload: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onPrint: () => void;
  onShare: () => void;
}) {
  const buttonClass = "rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50";
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" onClick={onPreview} className={`${buttonClass} border-amber-200 text-amber-800`}>Preview</button>
      <button type="button" onClick={onDownload} className={`${buttonClass} border-amber-200 text-amber-800`}>Download PDF</button>
      <button type="button" onClick={onPrint} className={buttonClass}>Print</button>
      <button type="button" onClick={onShare} className={`${buttonClass} border-emerald-200 text-emerald-800`}>Share on WhatsApp</button>
      <button type="button" onClick={onDuplicate} className={buttonClass}>Duplicate</button>
      <button type="button" onClick={onEdit} className={buttonClass}>Edit</button>
      <button type="button" onClick={onDelete} className={`${buttonClass} border-rose-200 text-rose-700`}>Delete</button>
    </div>
  );
}

function GsbEditor({
  values,
  clients,
  onChange,
}: {
  values: GsbProposalValues;
  clients: string[];
  onChange: (values: GsbProposalValues) => void;
}) {
  const update = <K extends keyof GsbProposalValues>(key: K, value: GsbProposalValues[K]) => onChange({ ...values, [key]: value });
  const updateBankName = (bankName: string) => {
    const earlierCircle = values.earlierCircle.replace(/Canara Bank/gi, bankName);
    onChange({ ...values, bankName, earlierCircle });
  };
  const listId = "amc-client-name-options";
  return (
    <>
      <datalist id={listId}>{clients.map((client) => <option key={client} value={client} />)}</datalist>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs font-semibold text-slate-700">Issuing Company / Office
          <select value={values.issuerAddress} onChange={(event) => update("issuerAddress", event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-normal">
            {AMC_PROPOSAL_OFFICES.map((address) => <option key={address} value={address}>{address}</option>)}
          </select>
        </label>
        <TextField label="Bank / Client Name" value={values.bankName} onChange={updateBankName} list={listId} />
        <TextField label="Office / Circle Address" value={values.officeAddress} onChange={(value) => update("officeAddress", value)} />
        <TextField label="Date" value={values.date} onChange={(value) => update("date", value)} />
        <TextField label="Earlier Work Order Circle / Reference" value={values.earlierCircle} onChange={(value) => update("earlierCircle", value)} />
        <TextField label="Earlier Work Order Date" value={values.earlierOrderDate} onChange={(value) => update("earlierOrderDate", value)} />
      </div>
      <section className="mt-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div><h4 className="font-bold text-slate-900">Editable commercial rate chart</h4><p className="text-xs text-slate-500">All descriptions, units and rates are editable.</p></div>
          <button type="button" disabled={values.rates.length >= 50} onClick={() => update("rates", [...values.rates, { id: crypto.randomUUID(), srNo: String(values.rates.length + 1), description: "", unit: "", rate: "" }])} className="rounded-lg border border-amber-300 px-3 py-2 text-xs font-bold text-amber-800 hover:bg-amber-50 disabled:opacity-40">+ Add rate row</button>
        </div>
        <div className="space-y-3">
          {values.rates.map((rate, index) => (
            <div key={rate.id} className="grid gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-[70px_1fr_130px_120px_auto]">
              <label className="text-[10px] font-bold text-slate-500">Sr. No.<input required value={rate.srNo} onChange={(event) => update("rates", values.rates.map((item) => item.id === rate.id ? { ...item, srNo: event.target.value } : item))} className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-2 text-xs font-normal text-slate-800" /></label>
              <label className="text-[10px] font-bold text-slate-500">Description<textarea required rows={3} value={rate.description} onChange={(event) => update("rates", values.rates.map((item) => item.id === rate.id ? { ...item, description: event.target.value } : item))} className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-2 text-xs font-normal text-slate-800" /></label>
              <label className="text-[10px] font-bold text-slate-500">Unit<input required value={rate.unit} onChange={(event) => update("rates", values.rates.map((item) => item.id === rate.id ? { ...item, unit: event.target.value } : item))} className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-2 text-xs font-normal text-slate-800" /></label>
              <label className="text-[10px] font-bold text-slate-500">Rate (₹)<input required value={rate.rate} onChange={(event) => update("rates", values.rates.map((item) => item.id === rate.id ? { ...item, rate: event.target.value } : item))} className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-2 text-xs font-normal text-slate-800" /></label>
              <button type="button" disabled={values.rates.length === 1} onClick={() => update("rates", values.rates.filter((item) => item.id !== rate.id))} className="self-end rounded px-2 py-2 text-xs font-semibold text-rose-700 disabled:opacity-40" aria-label={`Remove rate row ${index + 1}`}>Remove</button>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

function LedEditor({
  values,
  clients,
  onChange,
}: {
  values: LedProposalValues;
  clients: string[];
  onChange: (values: LedProposalValues) => void;
}) {
  const update = <K extends keyof LedProposalValues>(key: K, value: LedProposalValues[K]) => onChange({ ...values, [key]: value });
  const updateBankName = (bankName: string) => {
    const previousName = values.bankName || "Bank of India";
    const subject = values.subject.includes(previousName)
      ? values.subject.replaceAll(previousName, bankName)
      : values.subject.replaceAll("Bank of India", bankName);
    onChange({ ...values, bankName, subject });
  };
  const listId = "amc-client-name-options";
  return (
    <>
      <datalist id={listId}>{clients.map((client) => <option key={client} value={client} />)}</datalist>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs font-semibold text-slate-700">Issuing Company / Office
          <select value={values.issuerAddress} onChange={(event) => update("issuerAddress", event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-normal">
            {AMC_PROPOSAL_OFFICES.map((address) => <option key={address} value={address}>{address}</option>)}
          </select>
        </label>
        <TextField label="Ref No." value={values.refNo} onChange={(value) => update("refNo", value)} />
        <TextField label="Date" value={values.date} onChange={(value) => update("date", value)} />
        <TextField label="Recipient Designation" value={values.recipientDesignation} onChange={(value) => update("recipientDesignation", value)} />
        <TextField label="Bank / Client Name" value={values.bankName} onChange={updateBankName} list={listId} />
        <TextField label="Office / Branch" value={values.officeBranch} onChange={(value) => update("officeBranch", value)} />
        <TextField label="Screen Title" value={values.screenTitle} onChange={(value) => update("screenTitle", value)} />
        <TextField label="Original Quotation Ref." value={values.originalRef} onChange={(value) => update("originalRef", value)} />
        <TextField label="Original Quotation Date" value={values.originalDate} onChange={(value) => update("originalDate", value)} />
        <label className="block text-xs font-semibold text-slate-700 sm:col-span-2">Subject
          <textarea rows={2} value={values.subject} onChange={(event) => update("subject", event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-normal" />
        </label>
      </div>
      <section className="mt-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div><h4 className="font-bold text-slate-900">Editable year-wise schedule</h4><p className="text-xs text-slate-500">Edit the year, AMC rate and charge wording.</p></div>
          <button type="button" disabled={values.schedule.length >= 50} onClick={() => update("schedule", [...values.schedule, { id: crypto.randomUUID(), year: `Year ${values.schedule.length + 1}`, rate: "", charge: "" }])} className="rounded-lg border border-amber-300 px-3 py-2 text-xs font-bold text-amber-800 hover:bg-amber-50 disabled:opacity-40">+ Add year</button>
        </div>
        <div className="space-y-2">
          {values.schedule.map((row, index) => (
            <div key={row.id} className="grid gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-3">
              <TextField label="Year" value={row.year} onChange={(value) => update("schedule", values.schedule.map((item) => item.id === row.id ? { ...item, year: value } : item))} />
              <TextField label="AMC Rate" value={row.rate} onChange={(value) => update("schedule", values.schedule.map((item) => item.id === row.id ? { ...item, rate: value } : item))} />
              <div className="flex items-end gap-2">
                <div className="flex-1"><TextField label="Charges" value={row.charge} onChange={(value) => update("schedule", values.schedule.map((item) => item.id === row.id ? { ...item, charge: value } : item))} /></div>
                <button type="button" disabled={values.schedule.length === 1} onClick={() => update("schedule", values.schedule.filter((item) => item.id !== row.id))} className="mb-0.5 rounded px-2 py-2 text-xs font-semibold text-rose-700 disabled:opacity-40" aria-label={`Remove year ${index + 1}`}>Remove</button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

function ProposalDialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-[90] flex items-start justify-center overflow-y-auto bg-slate-950/70 p-3 py-6 sm:p-6" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-6xl rounded-2xl bg-white shadow-2xl">
        {children}
      </section>
    </div>
  );
}

export default function AmcProposalGenerator() {
  const [proposals, setProposals] = useState<AmcProposal[]>([]);
  const [companies, setCompanies] = useState<CompanyProfile[]>([]);
  const [clients, setClients] = useState<string[]>([]);
  const [defaultCompanyId, setDefaultCompanyId] = useState(1);
  const [draft, setDraft] = useState<ProposalDraft | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [preview, setPreview] = useState<AmcProposal | null>(null);
  const [printRecord, setPrintRecord] = useState<AmcProposal | null>(null);
  const [bankFilter, setBankFilter] = useState("__all__");
  const [proposalSearch, setProposalSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const load = async () => {
      try {
        const [proposalResponse, companyResponse, clientResponse] = await Promise.all([
          fetch("/api/amc-proposals", { cache: "no-store", signal: controller.signal }),
          fetch("/api/companies", { cache: "no-store", signal: controller.signal }),
          fetch("/api/clients", { cache: "no-store", signal: controller.signal }),
        ]);
        const [proposalData, companyData, clientData]: [unknown, unknown, unknown] = await Promise.all([
          proposalResponse.json(), companyResponse.json(), clientResponse.json(),
        ]);
        if (!proposalResponse.ok) throw new Error(responseError(proposalData, "Saved proposals could not be loaded."));
        if (!companyResponse.ok) throw new Error(responseError(companyData, "Company branding could not be loaded."));
        if (!clientResponse.ok) throw new Error(responseError(clientData, "Client list could not be loaded."));
        if (!Array.isArray(proposalData) || !Array.isArray(companyData) || !Array.isArray(clientData)) {
          throw new Error("AMC proposal setup returned invalid data.");
        }
        if (!active) return;
        const loadedCompanies = companyData as CompanyProfile[];
        const preferredCompany = loadedCompanies.find((company) => company.active && company.companyName.trim().toLowerCase() === "indian art")
          ?? loadedCompanies.find((company) => company.active)
          ?? loadedCompanies[0];
        setProposals(proposalData.filter(isProposal));
        setCompanies(loadedCompanies);
        setClients(clientNamesFrom(clientData));
        if (preferredCompany) setDefaultCompanyId(preferredCompany.id);
      } catch (loadError) {
        if (active && !(loadError instanceof DOMException && loadError.name === "AbortError")) {
          setError(loadError instanceof Error ? loadError.message : "AMC proposal setup could not be loaded.");
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  useEffect(() => {
    if (!printRecord) return;
    const afterPrint = () => setPrintRecord(null);
    window.addEventListener("afterprint", afterPrint);
    const timer = window.setTimeout(() => window.print(), 150);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("afterprint", afterPrint);
    };
  }, [printRecord]);

  const companyById = useMemo(() => new Map(companies.map((company) => [company.id, company])), [companies]);
  const companyFor = (proposal: AmcProposal) => companyById.get(proposal.companyId) ?? companies.find((company) => company.companyName.trim().toLowerCase() === "indian art") ?? companies[0];
  const bankOptions = useMemo(() => {
    const banks = new Map<string, string>();
    for (const proposal of proposals) {
      const bankName = proposal.values.bankName.trim() || "Unspecified bank";
      const key = bankName.toLocaleLowerCase();
      if (!banks.has(key)) banks.set(key, bankName);
    }
    return [...banks.entries()]
      .map(([key, name]) => ({ key, name, count: proposals.filter((proposal) => (proposal.values.bankName.trim() || "Unspecified bank").toLocaleLowerCase() === key).length }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [proposals]);
  const proposalGroups = useMemo(() => {
    const query = proposalSearch.trim().toLocaleLowerCase();
    const groups = new Map<string, { name: string; proposals: AmcProposal[] }>();
    for (const proposal of proposals) {
      const bankName = proposal.values.bankName.trim() || "Unspecified bank";
      const key = bankName.toLocaleLowerCase();
      const searchable = `${proposalTitle(proposal)} ${bankName} ${proposal.values.date} ${proposal.updatedAt}`.toLocaleLowerCase();
      if ((bankFilter !== "__all__" && key !== bankFilter) || (query && !searchable.includes(query))) continue;
      const group = groups.get(key) ?? { name: bankName, proposals: [] };
      group.proposals.push(proposal);
      groups.set(key, group);
    }
    const sortedGroups = [...groups.values()];
    for (const group of sortedGroups) {
      group.proposals.sort((a, b) => proposalSortTimestamp(b) - proposalSortTimestamp(a)
        || b.updatedAt.localeCompare(a.updatedAt));
    }
    return sortedGroups.sort((a, b) => proposalSortTimestamp(b.proposals[0]) - proposalSortTimestamp(a.proposals[0])
      || a.name.localeCompare(b.name));
  }, [bankFilter, proposalSearch, proposals]);

  const openNew = (templateId: AmcProposalTemplateId) => {
    setError("");
    setNotice("");
    setEditingId(null);
    setDraft(templateId === "gsb"
      ? { templateId, companyId: defaultCompanyId, values: defaultGsbProposalValues() }
      : { templateId, companyId: defaultCompanyId, values: defaultLedProposalValues() });
  };

  const openEdit = (proposal: AmcProposal) => {
    setError("");
    setNotice("");
    setEditingId(proposal.id);
    setDraft(structuredClone(proposal));
  };

  const saveDraft = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/amc-proposals", {
        method: editingId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...(editingId ? { id: editingId } : {}), ...draft }),
      });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(responseError(data, "AMC proposal could not be saved."));
      if (!isProposal(data)) throw new Error("AMC proposal API returned an invalid saved proposal.");
      setProposals((current) => editingId
        ? current.map((proposal) => proposal.id === data.id ? data : proposal)
        : [data, ...current]);
      setDraft(null);
      setNotice(editingId ? "AMC proposal updated." : "AMC proposal saved.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "AMC proposal could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const duplicateProposal = async (proposal: AmcProposal) => {
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/amc-proposals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ templateId: proposal.templateId, companyId: proposal.companyId, values: proposal.values }),
      });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(responseError(data, "AMC proposal could not be duplicated."));
      if (!isProposal(data)) throw new Error("AMC proposal API returned an invalid duplicate.");
      setProposals((current) => [data, ...current]);
      setNotice("Proposal duplicated.");
    } catch (duplicateError) {
      setError(duplicateError instanceof Error ? duplicateError.message : "AMC proposal could not be duplicated.");
    }
  };

  const deleteProposal = async (proposal: AmcProposal) => {
    if (!window.confirm(`Delete "${proposalTitle(proposal)}"? This cannot be undone.`)) return;
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/amc-proposals?id=${encodeURIComponent(proposal.id)}`, { method: "DELETE" });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(responseError(data, "AMC proposal could not be deleted."));
      setProposals((current) => current.filter((entry) => entry.id !== proposal.id));
      setNotice("Proposal deleted.");
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "AMC proposal could not be deleted.");
    }
  };

  const shareProposal = (proposal: AmcProposal) => {
    const text = `Sharing the ${proposal.templateId === "gsb" ? "Glow Sign Board" : "Digital LED Screen"} AMC proposal for ${proposal.values.bankName}. Download the PDF from the Service, AMC & Asset Management page and attach it to this chat.`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  };

  const printProposal = (proposal: AmcProposal) => setPrintRecord(proposal);
  const downloadProposal = async (proposal: AmcProposal) => {
    setError("");
    setNotice("");
    const company = companyFor(proposal);
    if (!company) {
      setError("A company branding profile is required to download this proposal.");
      return;
    }
    try {
      await downloadAmcProposalPdf(proposal, company);
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : "AMC proposal PDF could not be generated.");
    }
  };

  const renderProposalCard = (proposal: AmcProposal) => (
    <article key={proposal.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="font-bold text-slate-900">{proposalTitle(proposal)}</h4>
          <p className="mt-1 text-xs text-slate-500">{proposal.templateId === "gsb" ? "4-page Glow Sign Board proposal" : "2-page Digital LED Screen proposal"} · Proposal date {proposal.values.date} · Updated {new Date(proposal.updatedAt).toLocaleDateString("en-IN")}</p>
        </div>
      </div>
      <ProposalActions
        onPreview={() => setPreview(proposal)}
        onDownload={() => downloadProposal(proposal)}
        onEdit={() => openEdit(proposal)}
        onDuplicate={() => void duplicateProposal(proposal)}
        onDelete={() => void deleteProposal(proposal)}
        onPrint={() => printProposal(proposal)}
        onShare={() => shareProposal(proposal)}
      />
    </article>
  );

  const previewCompany = preview ? companyFor(preview) : undefined;
  const printCompany = printRecord ? companyFor(printRecord) : undefined;
  const editorCompany = draft ? companyById.get(draft.companyId) : undefined;

  return (
    <section className="space-y-5" aria-labelledby="amc-proposals-heading">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-amber-700">Ready-to-use documents</p>
          <h2 id="amc-proposals-heading" className="mt-1 text-xl font-bold text-slate-900">AMC Proposal Generator</h2>
          <p className="mt-1 max-w-3xl text-sm text-slate-500">Create complete, editable GSB and Digital LED AMC proposals with configured company branding.</p>
        </div>
      </div>

      {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</div>}
      {notice && <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div>}

      <div className="grid gap-4 lg:grid-cols-2">
        <article className="rounded-2xl border border-rose-200 bg-gradient-to-br from-white to-rose-50 p-5 shadow-sm">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-xl" aria-hidden="true">✦</span>
            <div className="flex-1"><h3 className="font-bold text-slate-900">Glow Sign Board (GSB) AMC Proposal</h3><p className="mt-1 text-sm text-slate-600">4-Page Ready Proposal · Editable commercial rates</p></div>
          </div>
          <button type="button" onClick={() => openNew("gsb")} disabled={loading} className="mt-4 rounded-lg bg-[#6a132a] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#541020] disabled:opacity-50">Create GSB Proposal</button>
        </article>
        <article className="rounded-2xl border border-blue-200 bg-gradient-to-br from-white to-blue-50 p-5 shadow-sm">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-100 text-xl" aria-hidden="true">▣</span>
            <div className="flex-1"><h3 className="font-bold text-slate-900">Digital LED Screen AMC Proposal</h3><p className="mt-1 text-sm text-slate-600">2-Page Ready Proposal · Editable year-wise schedule</p></div>
          </div>
          <button type="button" onClick={() => openNew("digital-led")} disabled={loading} className="mt-4 rounded-lg bg-blue-800 px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-900 disabled:opacity-50">Create LED Screen Proposal</button>
        </article>
      </div>

      <section className="space-y-3" aria-labelledby="saved-amc-proposals">
        <div className="flex flex-wrap items-center justify-between gap-3"><h3 id="saved-amc-proposals" className="text-lg font-bold text-slate-900">Saved Proposals</h3><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">{proposals.length} saved</span></div>
        <input type="search" aria-label="Search saved proposals" value={proposalSearch} onChange={(event) => setProposalSearch(event.target.value)} placeholder="Search bank or proposal" className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-100" />
        {!loading && proposals.length > 0 && (
          <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Filter proposals by bank">
            <button type="button" aria-pressed={bankFilter === "__all__"} onClick={() => setBankFilter("__all__")} className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold ${bankFilter === "__all__" ? "border-amber-600 bg-amber-50 text-amber-900" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>All Banks ({proposals.length})</button>
            {bankOptions.map((bank) => <button key={bank.key} type="button" aria-pressed={bankFilter === bank.key} onClick={() => setBankFilter(bank.key)} className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold ${bankFilter === bank.key ? "border-amber-600 bg-amber-50 text-amber-900" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>{bank.name} ({bank.count})</button>)}
          </div>
        )}
        {loading ? <p className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-500">Loading saved proposals…</p> : proposals.length === 0 ? <p className="rounded-lg border border-dashed border-slate-300 bg-white p-5 text-center text-sm text-slate-500">Saved proposals will appear here.</p> : (
          proposalGroups.length === 0
            ? <p className="rounded-lg border border-dashed border-slate-300 bg-white p-5 text-center text-sm text-slate-500">No proposals match this bank or search.</p>
            : <div className="space-y-5">
              {proposalGroups.map((group) => (
                <section key={group.name.toLocaleLowerCase()} aria-label={`${group.name} proposals`}>
                  <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">{group.name} <span className="font-medium">({group.proposals.length})</span></h4>
                  <div className="space-y-3">{group.proposals.map(renderProposalCard)}</div>
                </section>
              ))}
            </div>
        )}
      </section>

      {draft && (
        <ProposalDialog title={editingId ? "Edit AMC proposal" : "Create AMC proposal"} onClose={() => setDraft(null)}>
          <form onSubmit={saveDraft}>
            <div className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-4">
              <div><h3 className="text-lg font-bold text-slate-900">{editingId ? "Edit saved proposal" : `New ${draft.templateId === "gsb" ? "GSB" : "Digital LED"} proposal`}</h3><p className="mt-1 text-xs text-slate-500">Update recipient details and commercial fields, then save to the proposal history.</p></div>
              <div className="flex gap-2"><button type="button" onClick={() => setDraft(null)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700">Cancel</button><button type="submit" disabled={saving} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{saving ? "Saving…" : editingId ? "Update Proposal" : "Save Proposal"}</button></div>
            </div>
            <div className="space-y-5 p-5">
              {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</div>}
              <label className="block max-w-xl text-xs font-semibold text-slate-700">Company branding profile
                <select value={draft.companyId} onChange={(event) => setDraft((current) => current ? { ...current, companyId: Number(event.target.value) } : current)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-normal">
                  {companies.filter((company) => company.active).map((company) => <option key={company.id} value={company.id}>{company.companyName}</option>)}
                </select>
              </label>
              {draft.templateId === "gsb"
                ? <GsbEditor values={draft.values} clients={clients} onChange={(values) => setDraft((current) => current?.templateId === "gsb" ? { ...current, values } : current)} />
                : <LedEditor values={draft.values} clients={clients} onChange={(values) => setDraft((current) => current?.templateId === "digital-led" ? { ...current, values } : current)} />}
              {editorCompany && <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">Preview/PDF header uses the configured {editorCompany.companyName} logo and company contact details when available.</p>}
            </div>
          </form>
        </ProposalDialog>
      )}

      {preview && previewCompany && (
        <ProposalDialog title={`Preview ${proposalTitle(preview)}`} onClose={() => setPreview(null)}>
          <div className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3">
            <div><h3 className="font-bold text-slate-900">{proposalTitle(preview)}</h3><p className="text-xs text-slate-500">Complete {preview.templateId === "gsb" ? "4-page" : "2-page"} document preview</p></div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => downloadProposal(preview)} className="rounded-lg bg-amber-700 px-3 py-2 text-xs font-bold text-white hover:bg-amber-800">Download PDF</button>
              <button type="button" onClick={() => printProposal(preview)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700">Print</button>
              <button type="button" onClick={() => shareProposal(preview)} className="rounded-lg border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-800">Share on WhatsApp</button>
              <button type="button" onClick={() => setPreview(null)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700">Close</button>
            </div>
          </div>
          <div className="max-h-[78vh] overflow-auto bg-slate-200 p-3 sm:p-6"><ProposalDocument proposal={preview} company={previewCompany} /></div>
        </ProposalDialog>
      )}

      {printRecord && printCompany && <div className="amc-print-root"><ProposalDocument proposal={printRecord} company={printCompany} /></div>}

      <style jsx global>{`
        .amc-proposal-document { display: flex; flex-direction: column; align-items: center; gap: 18px; }
        .amc-proposal-sheet { position: relative; display: flex; flex-direction: column; width: min(210mm, calc(100vw - 56px)); height: 297mm; min-height: 297mm; overflow: hidden; background: white; padding: 12mm 14mm 17mm; box-shadow: 0 3px 18px rgb(15 23 42 / 15%); }
        .amc-watermark { position: absolute; z-index: 0; top: 46%; left: 50%; transform: translate(-50%, -50%) rotate(-32deg); color: rgb(106 19 42 / 4%); font-size: 46px; font-weight: 900; white-space: nowrap; pointer-events: none; }
        .amc-page-content { flex: 1; padding-top: 5mm; overflow: hidden; }
        .amc-rate-page { font-size: 8px; }
        .amc-rate-page table { font-size: 7px; }
        .amc-terms-page { font-size: 8px; }
        .amc-print-root { display: none; }
        @page { size: A4 portrait; margin: 0; }
        @media print {
          body * { visibility: hidden !important; }
          .amc-print-root, .amc-print-root * { visibility: visible !important; }
          .amc-print-root { display: block !important; position: absolute !important; inset: 0 !important; width: 100% !important; }
          .amc-proposal-document { display: block !important; }
          .amc-proposal-sheet { width: 210mm !important; height: 297mm !important; min-height: 297mm !important; margin: 0 !important; padding: 12mm 14mm 17mm !important; box-shadow: none !important; break-after: page !important; page-break-after: always !important; }
          .amc-proposal-sheet:last-child { break-after: auto !important; page-break-after: auto !important; }
        }
      `}</style>
    </section>
  );
}
