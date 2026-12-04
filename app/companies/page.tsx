"use client";

import { type ChangeEvent, useEffect, useState } from "react";
import Image from "next/image";
import { quotationTemplates, type QuotationTemplateId } from "@/lib/quotation-templates";
import type { CompanyProfile } from "@/lib/company-types";

type Company = CompanyProfile;

type CompanyForm = Omit<Company, "id" | "code">;
type QuotationSettings = { defaultCompanyId: number; defaultTemplateId: QuotationTemplateId };

const blankCompany: CompanyForm = {
  companyName: "",
  legalName: "",
  logo: "",
  companySealSignature: "",
  letterheadImage: "",
  letterheadTopMarginMm: 0,
  letterheadBottomMarginMm: 0,
  letterheadLeftPaddingMm: 15,
  letterheadRightPaddingMm: 15,
  letterheadContentScalePercent: 100,
  businessType: "",
  taglineBusinessType: "",
  officeAddress: "",
  country: "",
  city: "",
  state: "",
  pincode: "",
  mobile: "",
  alternateMobile: "",
  email: "",
  website: "",
  gstin: "",
  pan: "",
  cin: "",
  invoicePrefix: "",
  quotationPrefix: "",
  bankName: "",
  accountNumber: "",
  ifsc: "",
  branch: "",
  upi: "",
  termsAndConditions: "",
  authorisedSignatoryName: "",
  authorisedSignatoryDesignation: "",
  active: true,
};

const inputClassName = "w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-100";

export default function CompaniesPage() {
  const [companies, setCompanies] = useState<Company[]>([]);
  const [settings, setSettings] = useState<QuotationSettings>({ defaultCompanyId: 0, defaultTemplateId: "classic" });
  const [savedSettings, setSavedSettings] = useState<QuotationSettings>(settings);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<CompanyForm>({ ...blankCompany });
  const [selectedCompany, setSelectedCompany] = useState<Company | null>(null);

  const loadData = async () => {
    try {
      const [companyResponse, settingsResponse] = await Promise.all([
        fetch("/api/companies", { cache: "no-store" }),
        fetch("/api/companies/settings", { cache: "no-store" }),
      ]);
      const [companyData, settingsData] = await Promise.all([companyResponse.json(), settingsResponse.json()]);
      if (!companyResponse.ok) throw new Error(companyData.error || "Companies could not be loaded.");
      if (!settingsResponse.ok) throw new Error(settingsData.error || "Quotation settings could not be loaded.");
      setCompanies(Array.isArray(companyData) ? companyData : []);
      setSettings(settingsData);
      setSavedSettings(settingsData);
      setError("");
    } catch (loadError) {
      console.error(loadError);
      setError(loadError instanceof Error ? loadError.message : "Company data could not be loaded.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/companies", { cache: "no-store" }).then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Companies could not be loaded.");
        return Array.isArray(data) ? data as Company[] : [];
      }),
      fetch("/api/companies/settings", { cache: "no-store" }).then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Quotation settings could not be loaded.");
        return data as QuotationSettings;
      }),
    ]).then(([companyData, settingsData]) => {
      if (active) {
        setCompanies(companyData);
        setSettings(settingsData);
        setSavedSettings(settingsData);
      }
    }).catch((loadError: unknown) => {
      console.error(loadError);
      if (active) setError(loadError instanceof Error ? loadError.message : "Company data could not be loaded.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  const openAdd = () => {
    setEditingId(null);
    setForm({ ...blankCompany });
    setError("");
    setShowForm(true);
  };

  const loadCompanyProfile = async (companyId: number) => {
    const response = await fetch(`/api/companies?id=${companyId}`, { cache: "no-store" });
    const data: unknown = await response.json();
    if (!response.ok) {
      const reason = typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
        ? data.error
        : "Company profile could not be loaded.";
      throw new Error(reason);
    }
    if (typeof data !== "object" || data === null || !("id" in data) || data.id !== companyId
      || !("companyName" in data) || typeof data.companyName !== "string"
      || !("companySealSignature" in data) || typeof data.companySealSignature !== "string") {
      throw new Error("Company profile returned an invalid response.");
    }
    return data as Company;
  };

  const openCompanyProfile = async (company: Company) => {
    try {
      setSelectedCompany(await loadCompanyProfile(company.id));
      setError("");
    } catch (profileError) {
      setError(profileError instanceof Error ? profileError.message : "Company profile could not be loaded.");
    }
  };

  const openEdit = async (company: Company) => {
    try {
      const fullCompany = await loadCompanyProfile(company.id);
      setEditingId(company.id);
      const details = { ...fullCompany };
      delete (details as Partial<Pick<Company, "id">>).id;
      delete (details as Partial<Pick<Company, "code">>).code;
      setForm(details);
      setError("");
      setShowForm(true);
    } catch (profileError) {
      setError(profileError instanceof Error ? profileError.message : "Company profile could not be loaded.");
    }
  };

  const updateForm = (field: keyof CompanyForm, value: string | boolean) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const uploadLogo = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!/(image\/png|image\/jpeg)/.test(file.type)) {
      setError("Choose a PNG or JPEG logo.");
      event.target.value = "";
      return;
    }
    if (file.size > 1_800_000) {
      setError("Logo must be smaller than 1.8 MB.");
      event.target.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") updateForm("logo", reader.result);
    };
    reader.onerror = () => setError("Logo could not be read.");
    reader.readAsDataURL(file);
  };

  const uploadCompanySealSignature = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.type !== "image/png") {
      setError("Choose a PNG seal and signature image.");
      event.target.value = "";
      return;
    }
    if (file.size > 2_800_000) {
      setError("Company seal and signature must be smaller than 2.8 MB.");
      event.target.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        updateForm("companySealSignature", reader.result);
        setError("");
      }
    };
    reader.onerror = () => setError("Company seal and signature could not be read.");
    reader.readAsDataURL(file);
    event.target.value = "";
  };

  const saveCompany = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      setSaving(true);
      setError("");
      const response = await fetch("/api/companies", {
        method: editingId === null ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, id: editingId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Company could not be saved.");
      setShowForm(false);
      await loadData();
    } catch (saveError) {
      console.error(saveError);
      setError(saveError instanceof Error ? saveError.message : "Company could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const archiveCompany = async (company: Company) => {
    if (!company.active) return;
    if (companies.filter((entry) => entry.active).length < 2) {
      setError("Keep at least one active company for new quotations.");
      return;
    }
    if (!window.confirm(`Delete ${company.companyName}? If transactions depend on this company, it will be archived instead and all records will be preserved.`)) return;
    try {
      const response = await fetch("/api/companies", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: company.id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Company could not be archived.");
      window.alert(data.archived ? `Company archived. ${data.transactionCount} linked transaction(s) were preserved.` : "Company deleted. No transactions depended on it.");
      await loadData();
    } catch (archiveError) {
      console.error(archiveError);
      setError(archiveError instanceof Error ? archiveError.message : "Company could not be archived.");
    }
  };

  const saveSettings = async () => {
    try {
      setSettingsSaving(true);
      setError("");
      const response = await fetch("/api/companies/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Defaults could not be saved.");
      setSettings(data);
      setSavedSettings(data);
    } catch (settingsError) {
      console.error(settingsError);
      setError(settingsError instanceof Error ? settingsError.message : "Defaults could not be saved.");
    } finally {
      setSettingsSaving(false);
    }
  };

  const renderField = (label: string, key: keyof CompanyForm, type = "text") => (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-slate-700">{label}</span>
      <input type={type} value={String(form[key])} onChange={(event) => updateForm(key, event.target.value)} className={inputClassName} />
    </label>
  );

  const companyDetailFields: Array<[string, keyof CompanyForm]> = [
    ["Legal Name", "legalName"], ["Business Type", "businessType"], ["Tagline", "taglineBusinessType"],
    ["Office Address", "officeAddress"], ["City", "city"], ["State", "state"], ["Pincode", "pincode"], ["Country", "country"],
    ["Mobile", "mobile"], ["Alternate Mobile", "alternateMobile"], ["Email", "email"], ["Website", "website"],
    ["GSTIN", "gstin"], ["PAN", "pan"], ["CIN", "cin"], ["Invoice Prefix", "invoicePrefix"], ["Quotation Prefix", "quotationPrefix"], ["Bank Name", "bankName"], ["Account Number", "accountNumber"],
    ["IFSC", "ifsc"], ["Branch", "branch"], ["UPI", "upi"], ["Status", "active"],
  ];

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-5 md:px-8">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Company Master</h1>
          <p className="mt-1 text-sm text-slate-500">Manage company profiles and quotation defaults</p>
        </div>
        <button type="button" onClick={openAdd} className="rounded-lg bg-amber-400 px-5 py-3 text-sm font-bold text-slate-950 hover:bg-amber-300">+ Add Company</button>
      </header>

      <section className="space-y-5 p-5 md:p-8">
        {error && !showForm && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
        <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4">
            <h2 className="font-semibold">Quotation defaults</h2>
            <p className="mt-1 text-sm text-slate-500">Used when starting a new quotation. You can choose another company or design each time.</p>
          </div>
          <div className="grid grid-cols-1 items-end gap-4 md:grid-cols-[1fr_1fr_auto]">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">Default Company</span>
              <select value={settings.defaultCompanyId || ""} onChange={(event) => setSettings((current) => ({ ...current, defaultCompanyId: Number(event.target.value) }))} className={inputClassName}>
                <option value="">Select a company</option>
                {companies.filter((company) => company.active).map((company) => <option key={company.id} value={company.id}>{company.companyName}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">Default Quotation Template</span>
              <select value={settings.defaultTemplateId} onChange={(event) => setSettings((current) => ({ ...current, defaultTemplateId: event.target.value as QuotationTemplateId }))} className={inputClassName}>
                {quotationTemplates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}
              </select>
            </label>
            <button type="button" disabled={settingsSaving || (settings.defaultCompanyId === savedSettings.defaultCompanyId && settings.defaultTemplateId === savedSettings.defaultTemplateId)} onClick={() => void saveSettings()} className="rounded-lg bg-slate-950 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40">{settingsSaving ? "Saving..." : "Save Defaults"}</button>
          </div>
        </div>

        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="font-semibold">Company profiles</h2>
            <p className="mt-0.5 text-sm text-slate-500">Archived companies remain available on saved quotations.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px]">
              <thead className="bg-slate-50">
                <tr className="border-b border-slate-200 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-3.5">Company Name</th><th className="px-4 py-3.5">GSTIN</th><th className="px-4 py-3.5">City</th><th className="px-4 py-3.5">Mobile</th><th className="px-4 py-3.5">Status</th><th className="px-4 py-3.5">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? <tr><td colSpan={6} className="px-4 py-12 text-center text-sm text-slate-500">Loading companies...</td></tr> : companies.length === 0 ? <tr><td colSpan={6} className="px-4 py-12 text-center text-sm text-slate-500">No companies configured.</td></tr> : companies.map((company) => (
                  <tr key={company.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/70">
                    <td className="px-4 py-4"><div className="flex items-center gap-3">{company.logo ? <Image src={company.logo} alt="" width={48} height={36} unoptimized className="h-9 w-12 rounded border border-slate-200 object-contain p-1" /> : <span className="flex h-9 w-12 items-center justify-center rounded border border-slate-200 bg-slate-50 text-xs font-bold text-slate-400">{company.code}</span>}<span className="font-semibold">{company.companyName}</span></div></td>
                    <td className="px-4 py-4 text-sm">{company.gstin || "-"}</td><td className="px-4 py-4 text-sm">{company.city || "-"}</td><td className="px-4 py-4 text-sm">{company.mobile || "-"}</td>
                    <td className="px-4 py-4"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${company.active ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>{company.active ? "Active" : "Inactive"}</span></td>
                    <td className="px-4 py-4"><div className="flex gap-1.5"><button type="button" onClick={() => void openCompanyProfile(company)} className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-100">View</button><button type="button" onClick={() => void openEdit(company)} className="rounded-md border border-blue-200 px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50">Edit</button><button type="button" disabled={!company.active} onClick={() => void archiveCompany(company)} className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-40">Delete / Archive</button></div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {showForm && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-5">
        <form onSubmit={saveCompany} className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
          <header className="flex items-center justify-between border-b border-slate-200 px-5 py-4 sm:px-7"><div><p className="text-xs font-semibold uppercase tracking-wide text-amber-700">Company profile</p><h2 className="mt-0.5 text-xl font-bold">{editingId === null ? "Add Company" : "Edit Company"}</h2></div><button type="button" aria-label="Close company form" onClick={() => setShowForm(false)} className="rounded-md px-2 py-1 text-2xl leading-none text-slate-400 hover:bg-slate-100">×</button></header>
          <div className="overflow-y-auto p-5 sm:p-7">
            {error && <div role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className="block"><span className="mb-1 block text-xs font-semibold text-slate-700">Company Name *</span><input required value={form.companyName} onChange={(event) => updateForm("companyName", event.target.value)} className={inputClassName} /></label>
              {renderField("Legal Name", "legalName")}
              {renderField("Business Type", "businessType")}{renderField("Tagline", "taglineBusinessType")}
              <label className="block sm:col-span-2 lg:col-span-3"><span className="mb-1 block text-xs font-semibold text-slate-700">Logo (PNG or JPEG, up to 1.8 MB)</span><input type="file" accept="image/png,image/jpeg" onChange={uploadLogo} className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-xs file:font-semibold" />{form.logo && <div className="mt-3 flex items-center gap-3"><Image src={form.logo} alt="Company logo preview" width={192} height={64} unoptimized className="h-16 max-w-48 rounded border border-slate-200 object-contain p-2" /><button type="button" onClick={() => updateForm("logo", "")} className="text-xs font-semibold text-red-700 hover:underline">Remove logo</button></div>}</label>
              <label className="block sm:col-span-2 lg:col-span-3"><span className="mb-1 block text-xs font-semibold text-slate-700">Company Seal &amp; Signature (PNG, up to 2.8 MB)</span><input type="file" accept="image/png,.png" onChange={uploadCompanySealSignature} className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-xs file:font-semibold" />{form.companySealSignature && <div className="mt-3 flex items-center gap-3"><div className="flex h-28 w-56 items-center justify-center rounded border border-slate-200 bg-white p-2"><Image src={form.companySealSignature} alt="Company seal and signature preview" width={320} height={160} unoptimized className="h-full w-full object-contain" /></div><button type="button" onClick={() => updateForm("companySealSignature", "")} className="text-xs font-semibold text-red-700 hover:underline">Remove seal &amp; signature</button></div>}</label>
              {renderField("Office Address", "officeAddress")}{renderField("City", "city")}{renderField("State", "state")}{renderField("Pincode", "pincode")}{renderField("Country", "country")}
              {renderField("Mobile", "mobile", "tel")}{renderField("Alternate Mobile", "alternateMobile", "tel")}{renderField("Email", "email", "email")}{renderField("Website", "website", "url")}
              {renderField("GSTIN", "gstin")}{renderField("PAN", "pan")}{renderField("CIN", "cin")}{renderField("Invoice Prefix", "invoicePrefix")}{renderField("Quotation Prefix", "quotationPrefix")}{renderField("Bank Name", "bankName")}{renderField("Account Number", "accountNumber")}{renderField("IFSC", "ifsc")}{renderField("Branch", "branch")}{renderField("UPI", "upi")}
              <label className="flex items-center gap-2 text-sm font-medium text-slate-700"><input type="checkbox" checked={form.active} onChange={(event) => updateForm("active", event.target.checked)} className="h-4 w-4 accent-amber-500" />Active for new quotations</label>
              <label className="block sm:col-span-2 lg:col-span-3"><span className="mb-1 block text-xs font-semibold text-slate-700">Terms &amp; Conditions</span><textarea rows={4} value={form.termsAndConditions} onChange={(event) => updateForm("termsAndConditions", event.target.value)} className={inputClassName} /></label>
            </div>
          </div>
          <footer className="flex justify-end gap-3 border-t border-slate-200 px-5 py-4 sm:px-7"><button type="button" onClick={() => setShowForm(false)} disabled={saving} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold hover:bg-slate-50">Cancel</button><button type="submit" disabled={saving} className="rounded-lg bg-slate-950 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50">{saving ? "Saving..." : "Save Company"}</button></footer>
        </form>
      </div>}

      {selectedCompany && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedCompany(null); }}>
        <article className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-xl bg-white shadow-2xl">
          <header className="flex items-start justify-between border-b border-slate-200 px-5 py-5 sm:px-7"><div className="flex items-center gap-4">{selectedCompany.logo && <Image src={selectedCompany.logo} alt={`${selectedCompany.companyName} logo`} width={96} height={56} unoptimized className="h-14 max-w-24 object-contain" />}<div><p className="text-xs font-semibold uppercase tracking-wide text-amber-700">Company Profile</p><h2 className="mt-1 text-xl font-bold">{selectedCompany.companyName}</h2>{selectedCompany.legalName && <p className="text-sm text-slate-500">{selectedCompany.legalName}</p>}</div></div><button type="button" aria-label="Close" onClick={() => setSelectedCompany(null)} className="rounded-md px-2 py-1 text-2xl leading-none text-slate-400 hover:bg-slate-100">×</button></header>
          <dl className="grid grid-cols-1 gap-x-8 gap-y-4 p-5 sm:grid-cols-2 sm:p-7">{companyDetailFields.map(([label, key]) => <div key={key} className="border-b border-slate-100 pb-3"><dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-sm font-medium">{typeof selectedCompany[key] === "boolean" ? selectedCompany[key] ? "Active" : "Inactive" : selectedCompany[key] || "-"}</dd></div>)}{selectedCompany.companySealSignature && <div className="border-b border-slate-100 pb-3 sm:col-span-2"><dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">Company Seal &amp; Signature</dt><dd className="mt-2"><Image src={selectedCompany.companySealSignature} alt="Company seal and signature" width={320} height={160} unoptimized className="h-28 w-56 object-contain" /></dd></div>}<div className="border-b border-slate-100 pb-3 sm:col-span-2"><dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">Terms &amp; Conditions</dt><dd className="mt-1 whitespace-pre-wrap text-sm font-medium">{selectedCompany.termsAndConditions || "-"}</dd></div></dl>
          <footer className="flex justify-end gap-3 border-t border-slate-200 px-5 py-4 sm:px-7"><button type="button" onClick={() => { setSelectedCompany(null); void openEdit(selectedCompany); }} className="rounded-lg border border-blue-200 px-4 py-2.5 text-sm font-semibold text-blue-700 hover:bg-blue-50">Edit Company</button><button type="button" onClick={() => setSelectedCompany(null)} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold hover:bg-slate-50">Close</button></footer>
        </article>
      </div>}
    </main>
  );
}
