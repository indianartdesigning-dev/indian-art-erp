type WorkflowNavigationProps = {
  backLabel?: string;
  backDisabled?: boolean;
  onBack: () => void;
  nextLabel: string;
  nextDisabled?: boolean;
  nextType?: "button" | "submit";
  onNext?: () => void;
  theme?: "light" | "dark";
};

export default function WorkflowNavigation({
  backLabel = "Back",
  backDisabled = false,
  onBack,
  nextLabel,
  nextDisabled = false,
  nextType = "button",
  onNext,
  theme = "light",
}: WorkflowNavigationProps) {
  const isDark = theme === "dark";
  const backClassName = isDark
    ? "border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-500 hover:bg-slate-800"
    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50";
  const nextClassName = isDark
    ? "bg-emerald-400 text-slate-950 hover:bg-emerald-300"
    : "bg-slate-950 text-white hover:bg-slate-800";

  return (
    <footer className={`flex flex-col gap-3 border-t px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7 ${isDark ? "border-slate-800" : "border-slate-200"}`}>
      <button
        type="button"
        onClick={onBack}
        disabled={backDisabled}
        className={`min-h-11 w-full rounded-xl border px-5 py-3 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto ${backClassName}`}
      >
        {backLabel}
      </button>
      <button
        type={nextType}
        onClick={nextType === "button" ? onNext : undefined}
        disabled={nextDisabled}
        className={`min-h-11 w-full rounded-xl px-5 py-3 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto ${nextClassName}`}
      >
        {nextLabel}
      </button>
    </footer>
  );
}
