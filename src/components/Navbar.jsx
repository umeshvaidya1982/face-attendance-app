import React, { useState } from "react";

export default function Navbar({ page, setPage, currentUser, onLogout }) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navItems = [
    { id: "register", label: "रजिस्ट्रेशन", show: true },
    { id: "attendance", label: "अटेंडन्स कॅमेरा", show: Boolean(currentUser) },
    { id: "reports", label: "रिपोर्ट्स", show: Boolean(currentUser) },
    {
      id: "admin",
      label: "Admin सेटअप",
      show: currentUser?.role === "super_admin",
    },
  ].filter((item) => item.show);

  const handleNavigate = (targetPage) => {
    setPage(targetPage);
    setMobileMenuOpen(false);
  };

  return (
    <>
      {/* Top Sticky Header (Mobile, Tablet & Desktop) */}
      <header className="sticky top-0 z-40 bg-slate-900/95 backdrop-blur border-b border-slate-800 text-white shadow-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          {/* Brand Logo */}
          <button
            type="button"
            onClick={() => handleNavigate(currentUser ? "attendance" : "register")}
            className="flex items-center gap-2.5 text-left focus:outline-none"
          >
            <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-emerald-500 flex items-center justify-center font-extrabold text-white shadow">
              FA
            </span>
            <div>
              <div className="font-bold text-base sm:text-lg leading-tight tracking-tight">
                FaceAttend
              </div>
              <div className="text-[11px] text-slate-400 hidden sm:block">
                Smart Face Attendance
              </div>
            </div>
          </button>

          {/* Desktop & Tablet Horizontal Menu */}
          <nav className="hidden md:flex items-center gap-1.5">
            {navItems.map((item) => {
              const active = page === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  className={`px-3.5 py-2 rounded-xl text-sm font-medium transition-all ${
                    active
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "text-slate-300 hover:text-white hover:bg-slate-800"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Right User / Auth Action + Mobile Menu Toggle */}
          <div className="flex items-center gap-2">
            {currentUser ? (
              <div className="flex items-center gap-2">
                <span className="hidden lg:inline-flex items-center px-3 py-1 rounded-full text-xs font-medium bg-slate-800 text-slate-200 border border-slate-700">
                  {currentUser.full_name} ({currentUser.role === "super_admin" ? "Admin" : "Coordinator"})
                </span>
                <button
                  type="button"
                  onClick={onLogout}
                  className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-semibold transition"
                >
                  लॉगआउट
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => handleNavigate("login")}
                className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold transition ${
                  page === "login"
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-800 hover:bg-slate-700 text-slate-100"
                }`}
              >
                लॉगिन
              </button>
            )}

            {/* Mobile Hamburger Button */}
            <button
              type="button"
              aria-label="मेनू उघडा"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="md:hidden p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200"
            >
              <svg
                className="w-6 h-6"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                viewBox="0 0 24 24"
              >
                {mobileMenuOpen ? (
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M6 18L18 6M6 6l12 12"
                  />
                ) : (
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M4 6h16M4 12h16M4 18h16"
                  />
                )}
              </svg>
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden bg-slate-900 border-t border-slate-800 px-4 py-3 space-y-1.5 shadow-xl">
            {currentUser && (
              <div className="px-3 py-2 mb-2 rounded-xl bg-slate-800/80 text-xs text-slate-300">
                लॉगिन: <span className="font-semibold text-white">{currentUser.full_name}</span>
              </div>
            )}
            {navItems.map((item) => {
              const active = page === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  className={`w-full text-left px-3.5 py-2.5 rounded-xl text-sm font-medium transition ${
                    active
                      ? "bg-indigo-600 text-white"
                      : "text-slate-300 hover:bg-slate-800 hover:text-white"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        )}
      </header>

      {/* Mobile Fixed Bottom Tab Bar (Thumb-Friendly Navigation) */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur border-t border-slate-200 shadow-lg">
        <div className="flex items-stretch justify-around">
          {navItems.map((item) => {
            const active = page === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`flex-1 py-2.5 px-1 text-center text-xs font-semibold transition ${
                  active
                    ? "text-indigo-600 border-t-2 border-indigo-600 bg-indigo-50/60"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                {item.label}
              </button>
            );
          })}
          {!currentUser && (
            <button
              type="button"
              onClick={() => handleNavigate("login")}
              className={`flex-1 py-2.5 px-1 text-center text-xs font-semibold transition ${
                page === "login"
                  ? "text-indigo-600 border-t-2 border-indigo-600 bg-indigo-50/60"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              लॉगिन
            </button>
          )}
        </div>
      </nav>
    </>
  );
}