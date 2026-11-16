"use client";

import { type FormEvent, useEffect, useState } from "react";
import type { CompanyProfile } from "@/lib/company-types";
import type { AccountingItem, PurchaseOrder, Supplier, TaxMode } from "@/lib/accounting-types";
import { calculateTax } from "@/lib/accounting-math";
import { productDescriptionPlainText } from "@/lib/product-description-pdf";
import { downloadPurchaseOrderPdf } from "@/lib/purchase-pdf";

type Product = { id: number; name: string; category: string; unit: string; purchaseRate: number; salesRate: number; gst: number; hsn?: string; description?: string; active: boolean };
type OrderForm = { companyId: string; supplierId: string; date: string; expectedDeliveryDate: string; deliveryLocation: string; deliveryInstructions: string; terms: string; taxMode: TaxMode; items: AccountingItem[]; notes: string };
const inputClass = "w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-amber-500";
const blankLine = (id = 1): AccountingItem => ({ id, productId: null, productName: "", unit: "", quantity: 1, rate: 0, discountPercent: 0, discountAmount: 0, gstRate: 0, grossAmount: 0, taxableAmount: 0, taxAmount: 0, amount: 0 });
const blankForm = (): OrderForm => ({ companyId: "", supplierId: "", date: "", expectedDeliveryDate: "", deliveryLocation: "", deliveryInstructions: "", terms: "", taxMode: "local", items: [blankLine()], notes: "" });
const currency = (value: number) => `₹${Number(value || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const today = () => { const date = new Date(); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; };
const receivedQuantity = (order: PurchaseOrder, item: PurchaseOrder["items"][number]) => item.receivedQuantity ?? (order.purchaseId ? item.quantity : 0);
const remainingQuantity = (order: PurchaseOrder, item: PurchaseOrder["items"][number]) => Math.max(0, item.quantity - receivedQuantity(order, item));

export default function PurchaseOrdersPage() {
	const [companies, setCompanies] = useState<CompanyProfile[]>([]);
	const [suppliers, setSuppliers] = useState<Supplier[]>([]);
	const [products, setProducts] = useState<Product[]>([]);
	const [orders, setOrders] = useState<PurchaseOrder[]>([]);
	const [companyId, setCompanyId] = useState("");
	const [form, setForm] = useState<OrderForm>(blankForm());
	const [editingId, setEditingId] = useState<number | null>(null);
	const [showForm, setShowForm] = useState(false);
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);
	const [receiving, setReceiving] = useState(false);
	const [receivingOrder, setReceivingOrder] = useState<PurchaseOrder | null>(null);
	const [receiptDate, setReceiptDate] = useState("");
	const [receiptQuantities, setReceiptQuantities] = useState<Record<number, string>>({});
	const [receiptKey, setReceiptKey] = useState("");
	const [error, setError] = useState("");

	const loadCompanyData = async (id: string) => {
		const query = id ? `?companyId=${id}` : "";
		const [orderResponse, supplierResponse] = await Promise.all([fetch(`/api/purchase-orders${query}`, { cache: "no-store" }), fetch(`/api/suppliers${query}`, { cache: "no-store" })]);
		const [orderData, supplierData] = await Promise.all([orderResponse.json(), supplierResponse.json()]);
		if (!orderResponse.ok || !supplierResponse.ok) throw new Error(orderData.error || supplierData.error || "Purchase order data could not be loaded.");
		setOrders(orderData); setSuppliers(supplierData);
	};

	useEffect(() => {
		let active = true;
		Promise.all([
			fetch("/api/companies", { cache: "no-store" }).then(async (response) => { const data = await response.json(); if (!response.ok) throw new Error(data.error); return data as CompanyProfile[]; }),
			fetch("/api/products", { cache: "no-store" }).then(async (response) => { const data = await response.json(); if (!response.ok) throw new Error(data.error); return data as Product[]; }),
		]).then(async ([companyData, productData]) => {
			if (!active) return;
			setCompanies(companyData); setProducts(productData);
			const company = companyData.find((entry) => entry.active);
			if (company) { const id = String(company.id); setCompanyId(id); const query = `?companyId=${id}`; const [orderResponse, supplierResponse] = await Promise.all([fetch(`/api/purchase-orders${query}`), fetch(`/api/suppliers${query}`)]); const [orderData, supplierData] = await Promise.all([orderResponse.json(), supplierResponse.json()]); if (!orderResponse.ok || !supplierResponse.ok) throw new Error("Purchase order data could not be loaded."); if (active) { setOrders(orderData); setSuppliers(supplierData); } }
		}).catch((loadError: unknown) => { if (active) setError(loadError instanceof Error ? loadError.message : "Purchase order data could not be loaded."); }).finally(() => { if (active) setLoading(false); });
		return () => { active = false; };
	}, []);

	const totals = calculateTax(form.items, form.taxMode);
	const openAdd = () => { setEditingId(null); setForm({ ...blankForm(), companyId, date: today() }); setShowForm(true); setError(""); };
	const openEdit = (order: PurchaseOrder) => { setEditingId(order.id); setForm({ companyId: String(order.companyId), supplierId: String(order.supplierId), date: order.date, expectedDeliveryDate: order.expectedDeliveryDate ?? "", deliveryLocation: order.deliveryLocation ?? "", deliveryInstructions: order.deliveryInstructions ?? "", terms: order.terms ?? "", taxMode: order.taxMode, items: order.items.map((item) => ({ ...item })), notes: order.notes }); setShowForm(true); };
	const selectProduct = (itemId: number, id: string) => { const product = products.find((entry) => String(entry.id) === id); setForm((current) => ({ ...current, items: current.items.map((item) => item.id === itemId ? { ...item, productId: product?.id ?? null, productName: product?.name ?? "", description: productDescriptionPlainText(product?.description), hsn: product?.hsn ?? "", unit: product?.unit ?? "", rate: Number(product?.purchaseRate ?? product?.salesRate ?? 0), gstRate: Number(product?.gst ?? 0) } : item) })); };
	const updateLine = (id: number, field: "quantity" | "rate" | "discountPercent" | "gstRate", value: string) => setForm((current) => ({ ...current, items: current.items.map((item) => item.id === id ? { ...item, [field]: Math.max(0, Number(value) || 0) } : item) }));
	const openReceipt = (order: PurchaseOrder) => {
		setReceivingOrder(order);
		setReceiptDate(today());
		setReceiptQuantities({});
		setReceiptKey(crypto.randomUUID());
		setError("");
	};

	const saveOrder = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		try { setSaving(true); setError(""); const response = await fetch("/api/purchase-orders", { method: editingId === null ? "POST" : "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...form, id: editingId, companyId: Number(form.companyId), supplierId: Number(form.supplierId) }) }); const data = await response.json(); if (!response.ok) throw new Error(data.error || "Purchase order could not be saved."); setShowForm(false); await loadCompanyData(companyId); }
		catch (saveError) { setError(saveError instanceof Error ? saveError.message : "Purchase order could not be saved."); } finally { setSaving(false); }
	};

	const saveReceipt = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (!receivingOrder) return;
		try {
			setReceiving(true);
			setError("");
			const items = receivingOrder.items
				.map((item) => ({ purchaseOrderItemId: item.id, quantity: Number(receiptQuantities[item.id]) }))
				.filter((item) => Number.isFinite(item.quantity) && item.quantity > 0);
			if (!items.length) throw new Error("Enter a positive received quantity for at least one item.");
			const response = await fetch("/api/purchase-orders/receipts", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ companyId: receivingOrder.companyId, purchaseOrderId: receivingOrder.id, receiptDate, idempotencyKey: receiptKey, items }),
			});
			const data = await response.json();
			if (!response.ok) throw new Error(data.error || "Purchase order receipt could not be saved.");
			setReceivingOrder(null);
			await loadCompanyData(companyId);
		} catch (receiveError) { setError(receiveError instanceof Error ? receiveError.message : "Purchase order receipt could not be saved."); }
		finally { setReceiving(false); }
	};

	const cancelOrder = async (order: PurchaseOrder) => { if (!window.confirm(`Cancel ${order.orderNumber}? The record will be preserved.`)) return; const response = await fetch("/api/purchase-orders", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: order.id }) }); const data = await response.json(); if (!response.ok) { setError(data.error || "Could not cancel purchase order."); return; } await loadCompanyData(companyId); };
	const changeStatus = async (order: PurchaseOrder, status: string) => { const response = await fetch("/api/purchase-orders", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: order.id, status }) }); const data = await response.json(); if (!response.ok) { setError(data.error || "Purchase order status could not be changed."); return; } await loadCompanyData(companyId); };

	return <main className="min-h-screen bg-slate-100 text-slate-900">
		<header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-5">
			<div><h1 className="text-2xl font-bold">Purchase Orders</h1><p className="mt-1 text-sm text-slate-500">Create orders, track staged receipts and convert each receipt to a bill</p></div>
			<button type="button" onClick={openAdd} disabled={!suppliers.length} className="rounded-lg bg-amber-400 px-5 py-3 text-sm font-bold text-slate-950 disabled:opacity-40">+ New Purchase Order</button>
		</header>
		<section className="space-y-5 p-5 md:p-8">
			{error && <div role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
			<div className="flex justify-between rounded-lg border bg-white p-4">
				<label><span className="mb-1 block text-xs font-semibold">Company</span><select value={companyId} onChange={(event) => { const id = event.target.value; setCompanyId(id); void loadCompanyData(id).catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "Could not load purchase orders.")); }} className="min-w-56 rounded border px-3 py-2">{companies.map((company) => <option key={company.id} value={company.id}>{company.companyName}</option>)}</select></label>
				<a href="/purchases" className="self-end text-sm font-semibold text-amber-700">Purchase Bills</a>
			</div>
			<div className="overflow-x-auto rounded-lg border bg-white">
				<table className="w-full min-w-[1100px]">
					<thead className="bg-slate-50"><tr className="text-left text-xs font-semibold uppercase text-slate-500"><th className="px-4 py-3">Order No.</th><th className="px-4 py-3">Date</th><th className="px-4 py-3">Supplier</th><th className="px-4 py-3">FY</th><th className="px-4 py-3 text-right">Ordered Total</th><th className="px-4 py-3">Receipt Progress</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Actions</th></tr></thead>
					<tbody>{loading ? <tr><td colSpan={8} className="p-10 text-center text-sm text-slate-500">Loading purchase orders...</td></tr> : orders.length ? orders.map((order) => {
						const hasReceivedItems = order.items.some((item) => receivedQuantity(order, item) > 0);
						const receiptCount = order.receipts?.filter((receipt) => !receipt.idempotencyKey.startsWith("legacy:")).length ?? 0;
						return <tr key={order.id} className="border-t">
							<td className="px-4 py-3 font-semibold">{order.orderNumber}</td><td className="px-4 py-3 text-sm">{order.date}</td><td className="px-4 py-3 text-sm">{order.supplierSnapshot.name}</td><td className="px-4 py-3 text-sm">{order.financialYear}</td>
							<td className="px-4 py-3 text-right">{currency(order.total)}</td>
							<td className="px-4 py-3 text-sm"><div>{order.items.map((item) => `${item.productName}: ${receivedQuantity(order, item)} / ${item.quantity}`).join(" · ")}</div>{receiptCount > 0 && <a href="/purchases" className="text-xs font-semibold text-emerald-700">{receiptCount} receipt{receiptCount === 1 ? "" : "s"} · View bills</a>}{order.purchaseId && receiptCount === 0 && <a href="/purchases" className="text-xs font-semibold text-emerald-700">Bill created · View bill</a>}</td>
							<td className="px-4 py-3 text-sm">{order.status}</td>
							<td className="px-4 py-3"><button type="button" onClick={() => downloadPurchaseOrderPdf(order)} className="mr-1 rounded border px-2 py-1 text-xs">PDF</button>{["Draft", "Pending Approval", "Pending"].includes(order.status) && !hasReceivedItems && <button type="button" onClick={() => openEdit(order)} className="mr-1 rounded border px-2 py-1 text-xs">Edit</button>}{order.status === "Draft" && <button type="button" onClick={() => void changeStatus(order, "Pending Approval")} className="mr-1 rounded border px-2 py-1 text-xs">Submit</button>}{order.status === "Pending Approval" && <><button type="button" onClick={() => void changeStatus(order, "Approved")} className="mr-1 rounded border border-emerald-200 px-2 py-1 text-xs text-emerald-800">Approve</button><button type="button" onClick={() => void changeStatus(order, "Draft")} className="mr-1 rounded border px-2 py-1 text-xs">Return to Draft</button></>}{order.status === "Approved" && <button type="button" onClick={() => void changeStatus(order, "Sent to Supplier")} className="mr-1 rounded border px-2 py-1 text-xs">Mark Sent</button>}{["Approved", "Sent to Supplier", "Pending", "Partially Received"].includes(order.status) && <button type="button" onClick={() => openReceipt(order)} className="mr-1 rounded border border-emerald-200 px-2 py-1 text-xs text-emerald-800">Receive Items</button>}{order.status !== "Cancelled" && !hasReceivedItems && <button type="button" onClick={() => void cancelOrder(order)} className="rounded border border-red-200 px-2 py-1 text-xs text-red-700">Cancel</button>}</td>
						</tr>;
					}) : <tr><td colSpan={8} className="p-10 text-center text-sm text-slate-500">No purchase orders for this company.</td></tr>}</tbody>
				</table>
			</div>
		</section>
		{showForm && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3"><form onSubmit={saveOrder} className="max-h-[92vh] w-full max-w-5xl overflow-y-auto rounded-xl bg-white p-5 shadow-2xl">
			<h2 className="mb-4 text-lg font-bold">{editingId ? "Edit Purchase Order" : "New Purchase Order"}</h2>
			<div className="grid gap-3 sm:grid-cols-3">
				<label><span className="mb-1 block text-xs font-semibold">Company</span><select required disabled={editingId !== null} value={form.companyId} onChange={(event) => setForm((current) => ({ ...current, companyId: event.target.value }))} className={inputClass}>{companies.map((company) => <option key={company.id} value={company.id}>{company.companyName}</option>)}</select></label>
				<label><span className="mb-1 block text-xs font-semibold">Supplier</span><select required value={form.supplierId} onChange={(event) => setForm((current) => ({ ...current, supplierId: event.target.value }))} className={inputClass}><option value="">Choose supplier</option>{suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select></label>
				<label><span className="mb-1 block text-xs font-semibold">Order Date</span><input required type="date" value={form.date} onChange={(event) => setForm((current) => ({ ...current, date: event.target.value }))} className={inputClass} /></label>
				<label><span className="mb-1 block text-xs font-semibold">Expected Delivery</span><input type="date" value={form.expectedDeliveryDate} onChange={(event) => setForm((current) => ({ ...current, expectedDeliveryDate: event.target.value }))} className={inputClass} /></label>
				<label className="sm:col-span-2"><span className="mb-1 block text-xs font-semibold">Delivery Location</span><input maxLength={300} value={form.deliveryLocation} onChange={(event) => setForm((current) => ({ ...current, deliveryLocation: event.target.value }))} className={inputClass} /></label>
				<label><span className="mb-1 block text-xs font-semibold">Tax Mode</span><select value={form.taxMode} onChange={(event) => setForm((current) => ({ ...current, taxMode: event.target.value as TaxMode }))} className={inputClass}><option value="local">Local · CGST + SGST</option><option value="interstate">Interstate · IGST</option></select></label>
			</div>
			<div className="my-4 space-y-2">{form.items.map((item) => <div key={item.id} className="grid items-end gap-2 sm:grid-cols-6">
				<label className="sm:col-span-2"><span className="mb-1 block text-xs font-semibold">Product</span><select value={item.productId ?? ""} onChange={(event) => selectProduct(item.id, event.target.value)} className={inputClass}><option value="">Choose</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}</select></label>
				<label><span className="mb-1 block text-xs font-semibold">Qty</span><input type="number" min="0.01" step="0.01" value={item.quantity} onChange={(event) => updateLine(item.id, "quantity", event.target.value)} className={inputClass} /></label>
				<label><span className="mb-1 block text-xs font-semibold">Rate</span><input type="number" min="0" step="0.01" value={item.rate} onChange={(event) => updateLine(item.id, "rate", event.target.value)} className={inputClass} /></label>
				<label><span className="mb-1 block text-xs font-semibold">Discount %</span><input type="number" min="0" max="100" step="0.01" value={item.discountPercent} onChange={(event) => updateLine(item.id, "discountPercent", event.target.value)} className={inputClass} /></label>
				<label><span className="mb-1 block text-xs font-semibold">GST %</span><input type="number" min="0" max="100" step="0.01" value={item.gstRate} onChange={(event) => updateLine(item.id, "gstRate", event.target.value)} className={inputClass} /></label>
			</div>)}<button type="button" onClick={() => setForm((current) => ({ ...current, items: [...current.items, blankLine(Date.now() + current.items.length)] }))} className="rounded border px-3 py-2 text-sm">+ Add Item</button></div>
			<div className="mb-4 rounded bg-slate-50 p-3 text-right text-sm">Taxable: {currency(totals.taxableAmount)} · GST: {currency(totals.cgst + totals.sgst + totals.igst)} · Total: <strong>{currency(totals.total)}</strong></div>
			<div className="grid gap-3 sm:grid-cols-2"><label><span className="mb-1 block text-xs font-semibold">Delivery Instructions</span><textarea rows={2} value={form.deliveryInstructions} onChange={(event) => setForm((current) => ({ ...current, deliveryInstructions: event.target.value }))} className={inputClass} /></label><label><span className="mb-1 block text-xs font-semibold">Terms &amp; Conditions</span><textarea rows={2} value={form.terms} onChange={(event) => setForm((current) => ({ ...current, terms: event.target.value }))} className={inputClass} /></label><label className="sm:col-span-2"><span className="mb-1 block text-xs font-semibold">Notes</span><textarea rows={2} value={form.notes} onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))} className={inputClass} /></label></div>
			<div className="mt-4 flex justify-end gap-2"><button type="button" onClick={() => setShowForm(false)} className="rounded border px-4 py-2 text-sm">Cancel</button><button type="submit" disabled={saving} className="rounded bg-slate-950 px-4 py-2 text-sm font-semibold text-white">{saving ? "Saving..." : "Save Order"}</button></div>
		</form></div>}
		{receivingOrder && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3"><form onSubmit={saveReceipt} className="max-h-[92vh] w-full max-w-5xl overflow-y-auto rounded-xl bg-white p-5 shadow-2xl">
			<h2 className="text-lg font-bold">Receive Items · {receivingOrder.orderNumber}</h2>
			<p className="mb-4 text-sm text-slate-500">Each saved receipt creates a purchase bill for only the quantities received now.</p>
			<label className="mb-4 block max-w-xs"><span className="mb-1 block text-xs font-semibold">Receipt Date</span><input required type="date" value={receiptDate} onChange={(event) => setReceiptDate(event.target.value)} className={inputClass} /></label>
			<div className="overflow-x-auto rounded border"><table className="w-full min-w-[750px] text-sm"><thead className="bg-slate-50"><tr className="text-left text-xs font-semibold uppercase text-slate-500"><th className="p-3">Item</th><th className="p-3 text-right">Ordered</th><th className="p-3 text-right">Previously Received</th><th className="p-3 text-right">Newly Received</th><th className="p-3 text-right">Remaining After Receipt</th></tr></thead>
				<tbody>{receivingOrder.items.map((item) => {
					const previous = receivedQuantity(receivingOrder, item);
					const remaining = remainingQuantity(receivingOrder, item);
					const newQuantity = Number(receiptQuantities[item.id]) || 0;
					return <tr key={item.id} className="border-t"><td className="p-3">{item.productName} <span className="text-slate-500">{item.unit}</span></td><td className="p-3 text-right">{item.quantity}</td><td className="p-3 text-right">{previous}</td><td className="p-3"><input aria-label={`Newly received ${item.productName}`} type="number" min="0" max={remaining} step="0.01" value={receiptQuantities[item.id] ?? ""} disabled={remaining <= 0} onChange={(event) => setReceiptQuantities((current) => ({ ...current, [item.id]: event.target.value }))} className={`${inputClass} min-w-28 text-right`} /></td><td className="p-3 text-right">{Math.max(0, remaining - newQuantity)}</td></tr>;
				})}</tbody></table></div>
			<div className="mt-4 flex justify-end gap-2"><button type="button" onClick={() => setReceivingOrder(null)} disabled={receiving} className="rounded border px-4 py-2 text-sm">Cancel</button><button type="submit" disabled={receiving} className="rounded bg-slate-950 px-4 py-2 text-sm font-semibold text-white">{receiving ? "Saving Receipt..." : "Save Receipt & Create Bill"}</button></div>
		</form></div>}
	</main>;
}
