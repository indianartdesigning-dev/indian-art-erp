"use client";

import { type FormEvent, useEffect, useMemo, useState } from "react";
import { shipToBranchKey, type ShipToDetails } from "@/lib/ship-to";

type Client = {
  id: number;
  name: string;
  companyName: string;
  contactPerson: string;
  mobile: string;
  alternateMobile: string;
  email: string;
  billingAddress: string;
  gstin: string;
  city: string;
  state: string;
  pincode: string;
  pan: string;
  clientType: string;
  openingBalance: number;
  creditLimit: number;
  paymentTerms: string;
  notes: string;
  active: boolean;
  savedBranches?: ShipToDetails[];
};

type ClientForm = Omit<Client, "id" | "openingBalance" | "creditLimit"> & {
  openingBalance: string;
  creditLimit: string;
};

const clientTypes = [
  "Corporate",
  "Bank",
  "Government",
  "Real Estate",
  "Retail",
  "Education",
  "Hospital",
  "Other",
];

const paymentTerms = ["Advance", "Immediate", "7 Days", "15 Days", "30 Days", "45 Days", "60 Days"];

const emptyForm: ClientForm = {
  name: "",
  companyName: "",
  contactPerson: "",
  mobile: "",
  alternateMobile: "",
  email: "",
  billingAddress: "",
  city: "",
  state: "",
  pincode: "",
  gstin: "",
  pan: "",
  clientType: "Corporate",
  openingBalance: "0",
  creditLimit: "0",
  paymentTerms: "Immediate",
  notes: "",
  active: true,
};

export default function ClientsPage() {
  const [clients, setClients] = useState<Client[]>([]);
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<ClientForm>(emptyForm);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [deletingBranchKey, setDeletingBranchKey] = useState<string | null>(null);
  const [branchError, setBranchError] = useState("");
  const [error, setError] = useState("");

  const fetchClients = async (): Promise<Client[]> => {
    const response = await fetch("/api/clients", { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || "Clients could not be loaded.");
    }
    return Array.isArray(data) ? data : [];
  };

  const loadClients = async () => {
    try {
      setClients(await fetchClients());
      setError("");
    } catch (err) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Clients could not be loaded.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let current = true;
    fetchClients()
      .then((data) => {
        if (current) {
          setClients(data);
          setError("");
        }
      })
      .catch((err: unknown) => {
        console.error(err);
        if (current) {
          setError(err instanceof Error ? err.message : "Clients could not be loaded.");
        }
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, []);

  // Search
  const filteredClients = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) {
      return clients;
    }

    return clients.filter((client) =>
      `${client.name} ${client.companyName} ${client.mobile || ""} ${client.email} ${client.gstin}`
        .toLowerCase()
        .includes(query)
    );
  }, [clients, search]);

  const openAddForm = () => {
    setEditingId(null);
    setForm({ ...emptyForm });
    setError("");
    setShowForm(true);
  };

  const openEditForm = (client: Client) => {
    setEditingId(client.id);
    setForm({
      name: client.name,
      companyName: client.companyName,
      contactPerson: client.contactPerson,
      mobile: client.mobile,
      alternateMobile: client.alternateMobile,
      email: client.email,
      billingAddress: client.billingAddress,
      city: client.city,
      state: client.state,
      pincode: client.pincode,
      gstin: client.gstin,
      pan: client.pan,
      clientType: client.clientType,
      openingBalance: String(client.openingBalance ?? 0),
      creditLimit: String(client.creditLimit ?? 0),
      paymentTerms: client.paymentTerms,
      notes: client.notes,
      active: client.active,
    });
    setError("");
    setShowForm(true);
  };

  const updateForm = (field: keyof ClientForm, value: string | boolean) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const saveClient = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!form.name.trim()) {
      setError("Client / Company Name is required.");
      return;
    }
    try {
      setSaving(true);
      setError("");
      const response = await fetch("/api/clients", {
        method: editingId === null ? "POST" : "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          ...form,
          id: editingId,
          name: form.name.trim(),
          companyName: form.companyName.trim(),
          contactPerson: form.contactPerson.trim(),
          mobile: form.mobile.trim(),
          alternateMobile: form.alternateMobile.trim(),
          email: form.email.trim(),
          billingAddress: form.billingAddress.trim(),
          city: form.city.trim(),
          state: form.state.trim(),
          pincode: form.pincode.trim(),
          gstin: form.gstin.trim().toUpperCase(),
          pan: form.pan.trim().toUpperCase(),
          openingBalance: Number(form.openingBalance || 0),
          creditLimit: Number(form.creditLimit || 0),
          notes: form.notes.trim(),
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Client could not be saved.");
      }
      setShowForm(false);
      setEditingId(null);
      setForm({ ...emptyForm });
      await loadClients();
    } catch (err) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Client could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const removeSavedBranch = async (branch: ShipToDetails) => {
    if (!selectedClient) return;
    const branchKey = shipToBranchKey(branch);
    try {
      setDeletingBranchKey(branchKey);
      setBranchError("");
      const savedBranches = (selectedClient.savedBranches ?? []).filter((entry) => shipToBranchKey(entry) !== branchKey);
      const response = await fetch("/api/clients", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: selectedClient.id, name: selectedClient.name, savedBranches }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Saved branch could not be removed.");
      const updatedClient = data as Client;
      setClients((current) => current.map((client) => client.id === updatedClient.id ? updatedClient : client));
      setSelectedClient(updatedClient);
    } catch (removeError) {
      console.error(removeError);
      setBranchError(removeError instanceof Error ? removeError.message : "Saved branch could not be removed.");
    } finally {
      setDeletingBranchKey(null);
    }
  };

  // Delete client
  const deleteClient = async (client: Client) => {
    const confirmed = confirm(`Permanently delete ${client.name}?`);

    if (!confirmed) {
      return;
    }

    try {
      setDeletingId(client.id);
      setError("");

      const response = await fetch("/api/clients", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ id: client.id }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Client could not be deleted.");
      }
      setClients((current) => current.filter((item) => item.id !== client.id));
    } catch (err) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Client could not be deleted.");
    } finally {
      setDeletingId(null);
    }
  };

  const renderField = (
    label: string,
    field: keyof ClientForm,
    options: { required?: boolean; type?: string; placeholder?: string } = {}
  ) => (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-slate-700">
        {label}{options.required ? " *" : ""}
      </span>
      <input
        type={options.type || "text"}
        required={options.required}
        placeholder={options.placeholder}
        value={String(form[field])}
        onChange={(event) => updateForm(field, event.target.value)}
        className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-amber-400"
      />
    </label>
  );

  const renderSelect = (
    label: string,
    field: "clientType" | "paymentTerms",
    options: string[]
  ) => (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-slate-700">{label}</span>
      <select
        value={form[field]}
        onChange={(event) => updateForm(field, event.target.value)}
        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-amber-400"
      >
        {options.map((option) => <option key={option}>{option}</option>)}
      </select>
    </label>
  );

  const formatCurrency = (value: number) =>
    `₹${Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900">
      {/* HEADER */}
      <header className="flex h-20 items-center justify-between border-b border-slate-200 bg-white px-5 md:px-8">
        <div>
          <h1 className="text-2xl font-bold">Clients &amp; Customer Master</h1>

          <p className="text-sm text-slate-500">
            Manage clients, contacts and customer information
          </p>
        </div>

        <button
          onClick={openAddForm}
          className="rounded-lg bg-amber-400 px-5 py-3 text-sm font-bold text-slate-950 hover:bg-amber-300"
        >
          + Add Client
        </button>
      </header>

      <div className="p-5 md:p-8">
        {/* ERROR */}
        {error && (
          <div className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
            {error}
          </div>
        )}

        {/* TOP AREA */}
        <div className="mb-6 flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:flex-row md:items-center md:justify-between">
          <div>
            <p className="text-sm text-slate-500">Total Clients</p>

            <p className="text-3xl font-bold">
              {loading ? "..." : clients.length}
            </p>
          </div>

          <div className="w-full md:w-96">
            <input
              type="text"
              placeholder="Search by client name, company, mobile, email or GSTIN"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-4 py-3 text-sm outline-none focus:border-amber-400"
            />
          </div>
        </div>

        {/* CLIENT TABLE */}
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
              <table className="w-full min-w-[1450px]">
              <thead className="bg-slate-50">
                <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="px-6 py-4">Client Name</th>
                  <th className="px-6 py-4">Company Name</th>
                  <th className="px-6 py-4">Contact Person</th>
                  <th className="px-6 py-4">Mobile</th>
                  <th className="px-6 py-4">Email</th>
                  <th className="px-6 py-4">City</th>
                  <th className="px-6 py-4">GSTIN</th>
                  <th className="px-6 py-4">Client Type</th>
                  <th className="px-6 py-4">Status</th>
                  <th className="px-6 py-4">Actions</th>
                </tr>
              </thead>

              <tbody>
                {loading ? (
                  <tr>
                    <td
                      colSpan={10}
                      className="px-6 py-12 text-center text-sm text-slate-500"
                    >
                      Loading clients...
                    </td>
                  </tr>
                ) : (
                  filteredClients.map((client) => (
                    <tr
                      key={client.id}
                      className="border-b border-slate-100 hover:bg-slate-50"
                    >
                      <td className="px-6 py-5 font-semibold">{client.name}</td>
                      <td className="px-6 py-5 text-sm">{client.companyName || "-"}</td>

                      <td className="px-6 py-5 text-sm">
                        {client.contactPerson || "-"}
                      </td>

                      <td className="px-6 py-5 text-sm">
                        {client.mobile || "-"}
                      </td>

                      <td className="px-6 py-5 text-sm">{client.email || "-"}</td>

                      <td className="px-6 py-5 text-sm">
                        {client.city || "-"}
                      </td>

                      <td className="px-6 py-5 text-sm">{client.gstin || "-"}</td>

                      <td className="px-6 py-5">
                        <span className="rounded-full bg-blue-100 px-3 py-1 text-xs font-semibold text-blue-700">
                          {client.clientType}
                        </span>
                      </td>

                      <td className="px-6 py-5">
                        <span className={`rounded-full px-3 py-1 text-xs font-semibold ${client.active ? "bg-green-100 text-green-700" : "bg-slate-100 text-slate-600"}`}>
                          {client.active ? "Active" : "Inactive"}
                        </span>
                      </td>

                      <td className="px-6 py-5">
                        <button type="button" onClick={() => setSelectedClient(client)} className="rounded-md border border-slate-300 px-3 py-2 text-xs font-semibold hover:bg-slate-50">
                          View
                        </button>
                        <button type="button" onClick={() => openEditForm(client)} className="rounded-md border border-blue-200 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-50">
                          Edit
                        </button>
                        <button
                          onClick={() => deleteClient(client)}
                          disabled={deletingId === client.id}
                          className="rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {deletingId === client.id
                            ? "Deleting..."
                            : "Delete"}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {!loading && filteredClients.length === 0 && (
            <div className="p-10 text-center text-sm text-slate-500">
              {search
                ? "Search ke according koi client nahi mila."
                : "No clients found."}
            </div>
          )}
        </div>
      </div>

      {/* ADD / EDIT CLIENT MODAL */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-5">
          <form onSubmit={saveClient} className="flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden overscroll-contain rounded-xl bg-white shadow-2xl">
            {/* MODAL HEADER */}
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-5">
              <div>
                <h2 className="text-xl font-bold">{editingId === null ? "Add Client" : "Edit Client"}</h2>

                <p className="text-xs text-slate-500">
                  Client and customer account details
                </p>
              </div>

              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="text-xl text-slate-400 hover:text-slate-900"
              >
                ✕
              </button>
            </div>

            {/* FORM */}
            <div className="grid grid-cols-1 gap-4 overflow-y-auto overscroll-contain p-5 sm:grid-cols-2 sm:p-6 lg:grid-cols-3">
              {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 sm:col-span-2 lg:col-span-3">{error}</p>}
              {renderField("Client / Company Name", "name", { required: true })}
              {renderField("Company Name", "companyName", { placeholder: "Optional legal or trading name" })}
              {renderField("Contact Person", "contactPerson")}
              {renderField("Mobile", "mobile", { type: "tel" })}
              {renderField("Alternate Mobile", "alternateMobile", { type: "tel" })}
              {renderField("Email", "email", { type: "email" })}
              <label className="block sm:col-span-2 lg:col-span-3">
                <span className="mb-1 block text-xs font-semibold text-slate-700">Billing Address</span>
                <textarea rows={2} value={form.billingAddress} onChange={(event) => updateForm("billingAddress", event.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-amber-400" />
              </label>
              {renderField("City", "city")}
              {renderField("State", "state")}
              {renderField("Pincode", "pincode")}
              {renderField("GSTIN", "gstin")}
              {renderField("PAN", "pan")}
              {renderSelect("Client Type", "clientType", clientTypes)}
              {renderField("Opening Balance (₹)", "openingBalance", { type: "number" })}
              {renderField("Credit Limit (₹)", "creditLimit", { type: "number" })}
              {renderSelect("Payment Terms", "paymentTerms", paymentTerms)}
              <label className="block sm:col-span-2 lg:col-span-3">
                <span className="mb-1 block text-xs font-semibold text-slate-700">Notes</span>
                <textarea rows={3} value={form.notes} onChange={(event) => updateForm("notes", event.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-amber-400" />
              </label>
              <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                <input type="checkbox" checked={form.active} onChange={(event) => updateForm("active", event.target.checked)} className="h-4 w-4 accent-amber-500" />
                Active
              </label>
            </div>

            {/* FOOTER */}
            <div className="flex justify-end gap-3 border-t border-slate-200 px-6 py-5">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                disabled={saving}
                className="rounded-lg border border-slate-300 px-5 py-3 text-sm font-semibold disabled:opacity-50"
              >
                Cancel
              </button>

              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-slate-950 px-5 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving ? "Saving..." : editingId === null ? "Save Client" : "Update Client"}
              </button>
            </div>
          </form>
        </div>
      )}

      {selectedClient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedClient(null); }}>
          <section aria-labelledby="client-details-heading" className="max-h-[92dvh] w-full max-w-3xl overflow-y-auto overscroll-contain rounded-xl bg-white shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-200 px-6 py-5">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-amber-700">Client Profile</p>
                <h2 id="client-details-heading" className="mt-1 text-xl font-bold">{selectedClient.name}</h2>
                <p className="mt-1 text-sm text-slate-500">{selectedClient.companyName || "Company name not provided"}</p>
              </div>
              <button type="button" aria-label="Close" onClick={() => setSelectedClient(null)} className="rounded-md px-2 py-1 text-2xl leading-none text-slate-400 hover:bg-slate-100 hover:text-slate-900">×</button>
            </div>
            <dl className="grid grid-cols-1 gap-x-8 gap-y-5 p-6 sm:grid-cols-2">
              {[
                ["Contact Person", selectedClient.contactPerson],
                ["Mobile", selectedClient.mobile],
                ["Alternate Mobile", selectedClient.alternateMobile],
                ["Email", selectedClient.email],
                ["Billing Address", selectedClient.billingAddress],
                ["City", selectedClient.city],
                ["State", selectedClient.state],
                ["Pincode", selectedClient.pincode],
                ["GSTIN", selectedClient.gstin],
                ["PAN", selectedClient.pan],
                ["Client Type", selectedClient.clientType],
                ["Status", selectedClient.active ? "Active" : "Inactive"],
                ["Opening Balance", formatCurrency(selectedClient.openingBalance)],
                ["Credit Limit", formatCurrency(selectedClient.creditLimit)],
                ["Payment Terms", selectedClient.paymentTerms],
                ["Notes", selectedClient.notes],
              ].map(([label, value]) => (
                <div key={label} className="min-w-0 border-b border-slate-100 pb-3">
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</dt>
                  <dd className="mt-1 whitespace-pre-wrap break-words text-sm font-medium text-slate-800">{value || "-"}</dd>
                </div>
              ))}
            </dl>
              {(selectedClient.savedBranches ?? []).length > 0 && (
                <div className="px-6 pb-6">
                  <h3 className="mb-3 text-sm font-bold text-slate-800">Saved Ship To Branches</h3>
                  {branchError && <p role="alert" className="mb-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{branchError}</p>}
                  <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                    {(selectedClient.savedBranches ?? []).map((branch, index) => {
                      const branchKey = shipToBranchKey(branch);
                      return (
                        <li key={`${branchKey}-${index}`} className="flex items-start justify-between gap-3 p-3">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-800">{branch.name || branch.companyName || "Unnamed site"}</p>
                            <p className="mt-1 whitespace-pre-wrap text-xs text-slate-500">{[branch.address, branch.city, branch.state, branch.pincode].filter(Boolean).join(", ") || "-"}</p>
                          </div>
                          <button type="button" aria-label={`Remove saved branch ${branch.name || branch.companyName || index + 1}`} disabled={deletingBranchKey === branchKey} onClick={() => void removeSavedBranch(branch)} className="shrink-0 rounded-md px-2 py-1 text-lg leading-none text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-50">×</button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            <div className="flex justify-end border-t border-slate-200 px-6 py-4">
              <button type="button" onClick={() => setSelectedClient(null)} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold hover:bg-slate-50">Close</button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}