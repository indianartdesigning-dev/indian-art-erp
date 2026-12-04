"use client";

import { useCallback, useEffect, useState } from "react";
import DOMPurify from "dompurify";
import ProductDescriptionEditor from "@/components/product-description-editor";
import {
  customUnitOptionValue,
  documentUnitFromSelection,
  documentUnitOptions,
  documentUnitSelectValue,
  isCustomDocumentUnit,
} from "@/lib/document-units";

type Product = {
  id: number;
  name: string;
  category: string;
  unit: string;
  description: string;
  purchaseRate: number;
  salesRate: number;
  gst: number;
  hsn: string;
  active: boolean;
  stockTracked?: boolean;
  reorderLevel?: number;
};

type ProductForm = {
  name: string;
  category: string;
  unit: string;
  description: string;
  purchaseRate: string;
  salesRate: string;
  gst: string;
  hsn: string;
  active: boolean;
  stockTracked: boolean;
  reorderLevel: string;
};

const emptyForm: ProductForm = {
  name: "",
  category: "",
  unit: "Sq.ft",
  description: "",
  purchaseRate: "",
  salesRate: "",
  gst: "18",
  hsn: "",
  active: true,
  stockTracked: false,
  reorderLevel: "0",
};

export default function ProductsPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<ProductForm>(emptyForm);
  const [customUnitSelected, setCustomUnitSelected] = useState(false);

  // LOAD PRODUCTS
  const loadProducts = useCallback(async () => {
    try {
      const response = await fetch("/api/products", {
        cache: "no-store",
      });

      if (!response.ok) {
        throw new Error("Products load nahi ho paaye.");
      }

      const data = await response.json();
      setProducts(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error(error);
      alert("Products load nahi ho paaye.");
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(loadProducts);
  }, [loadProducts]);

  // UPDATE FORM
  const updateForm = (
    field: keyof ProductForm,
    value: string | boolean
  ) => {
    setForm((prev) => ({
      ...prev,
      [field]: value,
    }));
  };

  // ADD
  const openAddForm = () => {
    setEditingId(null);
    setCustomUnitSelected(false);
    setForm({ ...emptyForm });
    setShowForm(true);
  };

  // EDIT
  const openEditForm = (product: Product) => {
    setEditingId(product.id);
    setCustomUnitSelected(isCustomDocumentUnit(product.unit));

    setForm({
      name: product.name,
      category: product.category,
      unit: product.unit,
      description: product.description || "",
      purchaseRate: String(product.purchaseRate ?? ""),
      salesRate: String(product.salesRate ?? ""),
      gst: String(product.gst ?? ""),
      hsn: product.hsn || "",
      active: product.active,
      stockTracked: product.stockTracked === true,
      reorderLevel: String(product.reorderLevel ?? 0),
    });

    setShowForm(true);
  };

  // SAVE / UPDATE
  const saveProduct = async () => {
    if (!form.name.trim()) {
      alert("Product / Service Name required hai.");
      return;
    }

    if (!form.category.trim()) {
      alert("Category required hai.");
      return;
    }

    if (!form.unit.trim()) {
      alert("Unit required hai.");
      return;
    }

    setSaving(true);

    try {
      const payload = {
        id: editingId,
        name: form.name.trim(),
        category: form.category.trim(),
        unit: form.unit.trim(),
        description: DOMPurify.sanitize(form.description, {
          ALLOWED_TAGS: ["p", "br", "strong", "b", "em", "i", "u", "ul", "ol", "li", "span"],
          ALLOWED_ATTR: ["style"],
          ALLOW_DATA_ATTR: false,
        }),
        purchaseRate: Number(form.purchaseRate || 0),
        salesRate: Number(form.salesRate || 0),
        gst: Number(form.gst || 0),
        hsn: form.hsn.trim(),
        active: form.active,
        stockTracked: form.stockTracked,
        reorderLevel: Number(form.reorderLevel || 0),
      };

      const method = editingId !== null ? "PUT" : "POST";

      const response = await fetch("/api/products", {
        method,
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || "Product save nahi ho paaya."
        );
      }

      setShowForm(false);
      setEditingId(null);
      setForm({ ...emptyForm });

      await loadProducts();

      alert(
        editingId !== null
          ? "Product successfully updated."
          : "Product successfully added."
      );
    } catch (error) {
      console.error(error);

      alert(
        error instanceof Error
          ? error.message
          : "Product save nahi ho paaya."
      );
    } finally {
      setSaving(false);
    }
  };

  const deleteProduct = async (product: Product) => {
    const confirmDelete = window.confirm(
      `Permanently delete ${product.name}? This removes it from Product Master.`
    );

    if (!confirmDelete) {
      return;
    }

    try {
      const response = await fetch("/api/products", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ id: product.id }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
              data.error || "Product could not be deleted."
        );
      }

      await loadProducts();

      alert("Product deleted.");
    } catch (error) {
      console.error(error);

      alert(
        error instanceof Error
          ? error.message
          : "Product delete nahi ho paaya."
      );
    }
  };

  // SEARCH
  const filteredProducts = products.filter((product) => {
    const text = `
      ${product.name}
      ${product.category}
      ${product.unit}
      ${product.hsn}
      ${product.description}
    `.toLowerCase();

    return text.includes(search.toLowerCase());
  });

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900">

      {/* HEADER */}
      <div className="border-b border-slate-200 bg-white px-7 py-5">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold">
              Product & Rate Master
            </h1>

            <p className="mt-1 text-sm text-slate-500">
              Manage products, services and rates
            </p>
          </div>

          <button
            type="button"
            onClick={openAddForm}
            className="rounded-lg bg-yellow-500 px-5 py-3 text-sm font-semibold text-slate-950 hover:bg-yellow-400"
          >
            + Add Product
          </button>
        </div>
      </div>

      {/* SUMMARY */}
      <div className="p-6">
        <div className="mb-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-5">
            <div>
              <p className="text-sm text-slate-500">
                Total Products
              </p>

              <p className="text-3xl font-bold">
                {products.length}
              </p>
            </div>

            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search product..."
              className="w-72 rounded-lg border border-slate-300 px-4 py-3 text-sm outline-none focus:border-yellow-500"
            />
          </div>
        </div>

        {/* TABLE */}
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1000px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase text-slate-600">
                  <th className="px-4 py-4">Product</th>
                  <th className="px-4 py-4">Category</th>
                  <th className="px-4 py-4">Unit</th>
                  <th className="px-4 py-4">Purchase Rate</th>
                  <th className="px-4 py-4">Sales Rate</th>
                  <th className="px-4 py-4">GST</th>
                  <th className="px-4 py-4">HSN/SAC</th>
                  <th className="px-4 py-4">Status</th>
                  <th className="px-4 py-4">Action</th>
                </tr>
              </thead>

              <tbody>
                {filteredProducts.length === 0 ? (
                  <tr>
                    <td
                      colSpan={9}
                      className="px-4 py-12 text-center text-sm text-slate-500"
                    >
                      No products found.
                    </td>
                  </tr>
                ) : (
                  filteredProducts.map((product) => (
                    <tr
                      key={product.id}
                      className="border-b border-slate-100 last:border-0"
                    >
                      <td className="px-4 py-4">
                        <div>
                          <p className="font-semibold">
                            {product.name}
                          </p>

                          {product.description && (
                            <div
                              className="mt-1 whitespace-pre-wrap text-xs text-slate-400 [&_ol]:list-inside [&_ol]:list-decimal [&_p]:my-1 [&_ul]:list-inside [&_ul]:list-disc"
                              dangerouslySetInnerHTML={{
                                __html: DOMPurify.sanitize(product.description, {
                                  ALLOWED_TAGS: ["p", "br", "strong", "b", "em", "i", "u", "ul", "ol", "li", "span"],
                                  ALLOWED_ATTR: ["style"],
                                  ALLOW_DATA_ATTR: false,
                                }),
                              }}
                            />
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-4 text-sm">
                        {product.category}
                      </td>

                      <td className="px-4 py-4 text-sm">
                        {product.unit}
                      </td>

                      <td className="px-4 py-4 text-sm font-medium">
                        ₹
                        {Number(
                          product.purchaseRate || 0
                        ).toLocaleString("en-IN")}
                      </td>

                      <td className="px-4 py-4 text-sm font-medium">
                        ₹
                        {Number(
                          product.salesRate || 0
                        ).toLocaleString("en-IN")}
                      </td>

                      <td className="px-4 py-4 text-sm">
                        {product.gst}%
                      </td>

                      <td className="px-4 py-4 text-sm">
                        {product.hsn || "-"}
                      </td>

                      <td className="px-4 py-4">
                        {product.active ? (
                          <span className="rounded-full bg-green-100 px-3 py-1 text-xs font-medium text-green-700">
                            Active
                          </span>
                        ) : (
                          <span className="rounded-full bg-red-100 px-3 py-1 text-xs font-medium text-red-700">
                            Inactive
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-4">
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => openEditForm(product)}
                            className="rounded-md border border-blue-300 px-3 py-2 text-xs font-medium text-blue-600 hover:bg-blue-50"
                          >
                            Edit
                          </button>

                          <button
                            type="button"
                            onClick={() => deleteProduct(product)}
                            className="rounded-md border border-red-300 px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-50"
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* ADD / EDIT MODAL */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto overscroll-contain bg-black/50 p-4">
          <div className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto overscroll-contain rounded-xl bg-white shadow-2xl">

            {/* MODAL HEADER */}
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-5">
              <div>
                <h2 className="text-xl font-bold">
                  {editingId !== null
                    ? "Edit Product"
                    : "Add New Product"}
                </h2>

                <p className="mt-1 text-sm text-slate-500">
                  {editingId !== null
                    ? "Update product / service details"
                    : "Create product / service rate master"}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="text-2xl text-slate-400 hover:text-slate-700"
              >
                ×
              </button>
            </div>

            {/* FORM */}
            <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 sm:p-6">

              {/* NAME */}
              <div>
                <label className="mb-2 block text-sm font-medium">
                  Product / Service Name *
                </label>

                <input
                  type="text"
                  value={form.name}
                  onChange={(e) =>
                    updateForm("name", e.target.value)
                  }
                  placeholder="e.g. P4 LED Digital Screen"
                  className="w-full rounded-lg border border-slate-300 px-4 py-3 text-sm outline-none focus:border-yellow-500"
                />
              </div>

              {/* CATEGORY */}
              <div>
                <label className="mb-2 block text-sm font-medium">
                  Category *
                </label>

                <input
                  type="text"
                  value={form.category}
                  onChange={(e) =>
                    updateForm("category", e.target.value)
                  }
                  placeholder="e.g. LED Display"
                  className="w-full rounded-lg border border-slate-300 px-4 py-3 text-sm outline-none focus:border-yellow-500"
                />
              </div>

              {/* UNIT */}
              <div>
                <label className="mb-2 block text-sm font-medium">
                  Unit *
                </label>

                <select
                  value={customUnitSelected || isCustomDocumentUnit(form.unit) ? customUnitOptionValue : documentUnitSelectValue(form.unit)}
                  onChange={(e) => {
                    setCustomUnitSelected(e.target.value === customUnitOptionValue);
                    setForm((current) => ({
                      ...current,
                      unit: documentUnitFromSelection(current.unit, e.target.value),
                    }));
                  }}
                  className="w-full rounded-lg border border-slate-300 px-4 py-3 text-sm outline-none focus:border-yellow-500"
                >
                  {documentUnitOptions.map((unit) => <option key={unit} value={unit}>{unit}</option>)}
                  <option value={customUnitOptionValue}>Custom...</option>
                </select>
                {(customUnitSelected || isCustomDocumentUnit(form.unit)) && (
                  <input
                    type="text"
                    required
                    value={form.unit}
                    onChange={(e) => updateForm("unit", e.target.value)}
                    placeholder="Enter custom unit (e.g., Set, Box, Rft, Pair)"
                    className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-3 text-sm outline-none focus:border-yellow-500"
                  />
                )}
              </div>

              {/* HSN */}
              <div>
                <label className="mb-2 block text-sm font-medium">
                  HSN / SAC Code
                </label>

                <input
                  type="text"
                  value={form.hsn}
                  onChange={(e) =>
                    updateForm("hsn", e.target.value)
                  }
                  placeholder="HSN / SAC"
                  className="w-full rounded-lg border border-slate-300 px-4 py-3 text-sm outline-none focus:border-yellow-500"
                />
              </div>

              {/* PURCHASE */}
              <div>
                <label className="mb-2 block text-sm font-medium">
                  Purchase Rate
                </label>

                <input
                  type="number"
                  min="0"
                  value={form.purchaseRate}
                  onChange={(e) =>
                    updateForm(
                      "purchaseRate",
                      e.target.value
                    )
                  }
                  placeholder="0.00"
                  className="w-full rounded-lg border border-slate-300 px-4 py-3 text-sm outline-none focus:border-yellow-500"
                />
              </div>

              {/* SALES */}
              <div>
                <label className="mb-2 block text-sm font-medium">
                  Sales Rate
                </label>

                <input
                  type="number"
                  min="0"
                  value={form.salesRate}
                  onChange={(e) =>
                    updateForm("salesRate", e.target.value)
                  }
                  placeholder="0.00"
                  className="w-full rounded-lg border border-slate-300 px-4 py-3 text-sm outline-none focus:border-yellow-500"
                />
              </div>

              {/* GST */}
              <div>
                <label className="mb-2 block text-sm font-medium">
                  GST %
                </label>

                <select
                  value={form.gst}
                  onChange={(e) =>
                    updateForm("gst", e.target.value)
                  }
                  className="w-full rounded-lg border border-slate-300 px-4 py-3 text-sm outline-none focus:border-yellow-500"
                >
                  <option value="0">0%</option>
                  <option value="5">5%</option>
                  <option value="12">12%</option>
                  <option value="18">18%</option>
                  <option value="28">28%</option>
                </select>
              </div>

              {/* ACTIVE */}
              <div className="col-span-2 grid gap-4 sm:grid-cols-2">
                <label className="flex items-center gap-2 text-sm font-medium">
                  <input
                    type="checkbox"
                    checked={form.stockTracked}
                    onChange={(event) => updateForm("stockTracked", event.target.checked)}
                    className="h-4 w-4"
                  />
                  Track physical stock
                </label>
                <label>
                  <span className="mb-2 block text-sm font-medium">Reorder level</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    disabled={!form.stockTracked}
                    value={form.reorderLevel}
                    onChange={(event) => updateForm("reorderLevel", event.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-4 py-3 text-sm outline-none focus:border-yellow-500 disabled:bg-slate-100"
                  />
                </label>
              </div>

              {/* ACTIVE */}
              <div className="flex items-center gap-3 pt-8">
                <input
                  type="checkbox"
                  checked={form.active}
                  onChange={(e) =>
                    updateForm(
                      "active",
                      e.target.checked
                    )
                  }
                  className="h-4 w-4"
                />

                <label className="text-sm font-medium">
                  Product Active
                </label>
              </div>

              {/* DESCRIPTION */}
              <div className="col-span-2">
                <label className="mb-2 block text-sm font-medium">
                  Description
                </label>

                <ProductDescriptionEditor
                  value={form.description}
                  onChange={(value) => updateForm("description", value)}
                  placeholder="Optional default description (leave blank to write custom specs per quotation/invoice)"
                />
              </div>
            </div>

            {/* FOOTER */}
            <div className="flex justify-end gap-3 border-t border-slate-200 px-6 py-4">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="rounded-lg border border-slate-300 px-5 py-3 text-sm font-semibold hover:bg-slate-50"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={saveProduct}
                disabled={saving}
                className="rounded-lg bg-slate-950 px-6 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving
                  ? "Saving..."
                  : editingId !== null
                  ? "Update Product"
                  : "Save Product"}
              </button>
            </div>

          </div>
        </div>
      )}
    </main>
  );
}