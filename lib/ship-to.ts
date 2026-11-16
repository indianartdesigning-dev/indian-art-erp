export type ShipToDetails = {
  name: string;
  companyName: string;
  contactPerson: string;
  mobile: string;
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
    address: billTo.billingAddress,
    city: billTo.city,
    state: billTo.state,
    pincode: billTo.pincode,
    gstin: billTo.gstin,
  };
}

export function normalizeShipTo(
  input: ShipToInput,
  billTo: BillToSource,
  sameAsBillTo: boolean
): ShipToDetails {
  if (sameAsBillTo) return shipToFromBillTo(billTo);
  return {
    name: String(input?.name ?? "").trim(),
    companyName: String(input?.companyName ?? "").trim(),
    contactPerson: String(input?.contactPerson ?? "").trim(),
    mobile: String(input?.mobile ?? "").trim(),
    address: String(input?.address ?? "").trim(),
    city: String(input?.city ?? "").trim(),
    state: String(input?.state ?? "").trim(),
    pincode: String(input?.pincode ?? "").trim(),
    gstin: String(input?.gstin ?? "").trim().toUpperCase(),
  };
}
