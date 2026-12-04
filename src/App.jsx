import React, { useEffect, useState } from "react";
import { supabase } from "./lib/supabaseClient";
import Navbar from "./components/Navbar";
import Login from "./pages/Login";
import Register from "./pages/Register";
import Attendance from "./pages/Attendance";
import Reports from "./pages/Reports";
import AdminSetup from "./pages/AdminSetup";

export default function App() {
  // URL मध्ये ?mode=register असल्यास थेट रजिस्ट्रेशन पेज उघडेल (विद्यार्थी/स्टाफसाठी शेअर करण्यायोग्य)
  const initialPage =
    new URLSearchParams(window.location.search).get("mode") === "register"
      ? "register"
      : "login";

  const [page, setPage] = useState(initialPage);
  const [currentUser, setCurrentUser] = useState(null);
  const [checkingSession, setCheckingSession] = useState(true);

  async function fetchProfile(authUser) {
    if (!authUser) {
      setCurrentUser(null);
      setCheckingSession(false);
      return;
    }
    const { data } = await supabase
      .from("profiles")
      .select("id, full_name, role")
      .eq("id", authUser.id)
      .single();

    setCurrentUser(data || null);
    setCheckingSession(false);
  }

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      fetchProfile(data.session?.user || null);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      fetchProfile(session?.user || null);
    });

    return () => listener.subscription.unsubscribe();
  }, []);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setCurrentUser(null);
    setPage("login");
  };

  if (checkingSession) {
    return <div className="p-6 text-center text-sm text-gray-500">लोड होत आहे...</div>;
  }

  return (
    <div className="min-h-screen bg-gray-100">
     <Navbar
        page={page}
        setPage={setPage}
        currentUser={currentUser}
        onLogout={handleLogout}
      />

      <main className="py-4">
        {page === "register" && <Register />}

        {page === "login" && (
          <Login
            onLoginSuccess={(profile) => {
              setCurrentUser(profile);
              setPage("attendance");
            }}
          />
        )}

        {page === "attendance" &&
          (currentUser ? (
            <Attendance currentUser={currentUser} />
          ) : (
            <Login
              onLoginSuccess={(profile) => {
                setCurrentUser(profile);
                setPage("attendance");
              }}
            />
          ))}

        {page === "reports" &&
          (currentUser ? (
            <Reports currentUser={currentUser} />
          ) : (
            <Login
              onLoginSuccess={(profile) => {
                setCurrentUser(profile);
                setPage("reports");
              }}
            />
          ))}

        {page === "admin" && <AdminSetup currentUser={currentUser} />}
      </main>
    </div>
  );
}