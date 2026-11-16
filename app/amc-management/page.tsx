import Link from "next/link";

const amcModules = [
  {
    title: "LED Screen AMC",
    description: "Manage LED screen maintenance contracts, warranties, and renewals.",
    href: "/amc",
    icon: "🖥️",
  },
  {
    title: "GSB Sign Board AMC",
    description: "Manage sign board maintenance, billing cycles, and service records.",
    href: "/gsb-amc",
    icon: "💡",
  },
];

export default function AmcManagementPage() {
  return (
    <main className="min-h-screen bg-slate-100 text-slate-900">
      <header className="border-b border-slate-200 bg-white px-5 py-5 md:px-8">
        <div className="mx-auto max-w-7xl">
          <Link href="/" className="text-xs font-semibold text-amber-700 hover:text-amber-800">
            ← Dashboard
          </Link>
          <h1 className="mt-2 text-2xl font-bold">AMC Management</h1>
          <p className="mt-1 text-sm text-slate-500">Choose a maintenance contract module to continue.</p>
        </div>
      </header>

      <div className="mx-auto grid max-w-7xl gap-5 p-5 md:grid-cols-2 md:p-8">
        {amcModules.map((module) => (
          <Link
            key={module.href}
            href={module.href}
            className="group rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:border-amber-300 hover:shadow-md"
          >
            <span className="text-3xl" aria-hidden="true">{module.icon}</span>
            <h2 className="mt-4 text-lg font-bold group-hover:text-amber-700">{module.title}</h2>
            <p className="mt-2 text-sm leading-6 text-slate-500">{module.description}</p>
            <span className="mt-5 inline-flex items-center text-sm font-semibold text-amber-700">
              Open module <span className="ml-2" aria-hidden="true">→</span>
            </span>
          </Link>
        ))}
      </div>
    </main>
  );
}
