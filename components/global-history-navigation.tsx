"use client";

import { usePathname } from "next/navigation";
import HistoryNavigation from "@/components/history-navigation";
import GlobalErpSearch from "@/components/global-erp-search";
import LanguageSwitcher from "@/components/language-switcher";

export default function GlobalHistoryNavigation() {
  const pathname = usePathname();

  if (pathname === "/login") return null;

  return (
    <div className={`sticky top-0 z-[200] flex min-w-0 items-center gap-2 border-b border-slate-200 bg-white/95 px-3 py-2 backdrop-blur sm:gap-4 sm:px-5 ${pathname === "/accounts-finance/summary" ? "print:hidden" : ""}`}>
      <GlobalErpSearch />
      <div className="flex shrink-0 items-center gap-1 sm:gap-3">
        <LanguageSwitcher />
        <HistoryNavigation />
      </div>
    </div>
  );
}
