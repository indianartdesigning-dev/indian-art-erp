"use client";

import { usePathname } from "next/navigation";
import HistoryNavigation from "@/components/history-navigation";
import GlobalErpSearch from "@/components/global-erp-search";

export default function GlobalHistoryNavigation() {
  const pathname = usePathname();

  if (pathname === "/login") return null;

  return (
    <div className="sticky top-0 z-[200] flex items-center gap-2 border-b border-slate-200 bg-white/95 px-3 py-2 backdrop-blur sm:gap-4 sm:px-5">
      <GlobalErpSearch />
      <HistoryNavigation />
    </div>
  );
}
