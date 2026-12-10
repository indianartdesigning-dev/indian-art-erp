import type { CompanyProfile } from "@/lib/company-types";

export type CompanyFilterRecord = {
  companyId?: number;
  companyName?: string;
  companySnapshot?: { companyName?: string };
  company?: { name?: string };
};

export type CompanyFilterOption = {
  key: string;
  name: string;
  ids: number[];
};

export function normalizeCompanyName(value: string) {
  return value.normalize("NFKC").trim().toLocaleLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
}

export function companyNameForFilter(record: CompanyFilterRecord, companies: CompanyProfile[] = []) {
  return companies.find((company) => company.id === record.companyId)?.companyName
    || record.companySnapshot?.companyName
    || record.companyName
    || record.company?.name
    || "";
}

export function buildCompanyFilterOptions(
  companies: CompanyProfile[],
  records: CompanyFilterRecord[]
): CompanyFilterOption[] {
  const options = new Map<string, CompanyFilterOption>();
  const addOption = (name: string, id?: number) => {
    const key = normalizeCompanyName(name);
    if (!key) return;
    const existing = options.get(key);
    if (existing) {
      if (id && !existing.ids.includes(id)) existing.ids.push(id);
      return;
    }
    options.set(key, { key, name: name.trim(), ids: id ? [id] : [] });
  };

  companies.forEach((company) => addOption(company.companyName, company.id));
  records.forEach((record) => addOption(companyNameForFilter(record, companies), record.companyId));
  return [...options.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }));
}

export function matchesCompanyFilter(record: CompanyFilterRecord, option: CompanyFilterOption, companies: CompanyProfile[] = []) {
  if (record.companyId !== undefined) {
    if (option.ids.includes(record.companyId)) return true;
    if (companies.some((company) => company.id === record.companyId)) return false;
  }
  return normalizeCompanyName(companyNameForFilter(record, companies)) === option.key;
}
