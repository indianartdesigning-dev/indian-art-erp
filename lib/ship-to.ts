export type ShipToDetails = {
  name: string;
  companyName: string;
  contactPerson: string;
  mobile: string;
  email: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  gstin: string;
};

export type BillToSource = {
  clientName: string;
  companyName: string;
  contactPerson: string;
  mobile: string;
  email?: string;
  billingAddress: string;
  city: string;
  state: string;
  pincode: string;
  gstin: string;
};

export type ShipToInput = Partial<ShipToDetails> | null | undefined;

export function shipToFromBillTo(billTo: BillToSource): ShipToDetails {
  return {
    name: billTo.clientName,
    companyName: billTo.companyName,
    contactPerson: billTo.contactPerson,
    mobile: billTo.mobile,
    email: billTo.email ?? "",
    address: billTo.billingAddress,
    city: billTo.city,
    state: billTo.state,
    pincode: billTo.pincode,
    gstin: billTo.gstin,
  };
}

export function normalizeShipToDetails(input: ShipToInput): ShipToDetails {
  return {
    name: String(input?.name ?? "").trim(),
    companyName: String(input?.companyName ?? "").trim(),
    contactPerson: String(input?.contactPerson ?? "").trim(),
    mobile: String(input?.mobile ?? "").trim(),
    email: String(input?.email ?? "").trim(),
    address: String(input?.address ?? "").trim(),
    city: String(input?.city ?? "").trim(),
    state: String(input?.state ?? "").trim(),
    pincode: String(input?.pincode ?? "").trim(),
    gstin: String(input?.gstin ?? "").trim().toUpperCase(),
  };
}

export function shipToRegisterDetails(input: ShipToInput) {
  const shipTo = normalizeShipToDetails(input);
  const primary = shipTo.name || shipTo.companyName || shipTo.city || "-";
  const location = shipTo.city || shipTo.address;
  const normalizedPrimary = primary.replace(/\s+/g, " ").toLocaleLowerCase();
  const normalizedLocation = location.replace(/\s+/g, " ").toLocaleLowerCase();
  return {
    primary,
    secondary: location && !normalizedPrimary.includes(normalizedLocation) ? location : "",
    hasData: Boolean(shipTo.name || shipTo.companyName || shipTo.address || shipTo.city),
  };
}

export function shipToSearchText(input: ShipToInput): string {
  const shipTo = normalizeShipToDetails(input);
  return [
    shipTo.name,
    shipTo.companyName,
    shipTo.address,
    shipTo.city,
    shipTo.state,
    shipTo.pincode,
  ].filter(Boolean).join(" ");
}

export function shipToBranchKey(branch: ShipToDetails) {
  const normalize = (value: string) => value.trim().replace(/\s+/g, " ").toLocaleLowerCase();
  return `${normalize(branch.name)}\u0000${normalize(branch.address)}`;
}

export function uniqueShipToBranches(branches: readonly ShipToInput[]): ShipToDetails[] {
  const unique = new Map<string, ShipToDetails>();
  for (const input of branches) {
    const branch = normalizeShipToDetails(input);
    if (!branch.name && !branch.address) continue;
    const key = shipToBranchKey(branch);
    if (!unique.has(key)) unique.set(key, branch);
  }
  return [...unique.values()];
}

export function upsertShipToBranch(branches: readonly ShipToInput[], input: ShipToInput): ShipToDetails[] {
  const branch = normalizeShipToDetails(input);
  if (!branch.name && !branch.address) return uniqueShipToBranches(branches);
  return uniqueShipToBranches([branch, ...branches]);
}

export function normalizeShipTo(
  input: ShipToInput,
  billTo: BillToSource,
  sameAsBillTo: boolean
): ShipToDetails {
  if (sameAsBillTo) return shipToFromBillTo(billTo);
  return normalizeShipToDetails(input);
}
