import { Navigate, Outlet } from "react-router-dom";
import { useEffect, useState } from "react";
import axios from "axios";
import { setOnlineStatus } from "../services/onlineStatus";
import LoadingScreen from "../components/LoadingScreen";
import { jwtDecode } from "jwt-decode";

export default function RequireAuth() {
    const [loading, setLoading] = useState(true);
    const [authorized, setAuthorized] = useState(false);

    useEffect(() => {
        const token = localStorage.getItem("token");

        if (!token) {
            setAuthorized(false);
            setLoading(false);
            return;
        }

        axios.get(`${import.meta.env.VITE_API_URL}/api/me`, {
            headers: { Authorization: `Bearer ${token}` }
        })
            .then((res) => {
                // Cache minimal user info for offline mode
                const user = res.data;
                if (user?.id) {
                    localStorage.setItem("user_id", user.id);
                    localStorage.setItem("username", user.username);
                    localStorage.setItem("email", user.email);
                    localStorage.setItem("user_cached", JSON.stringify({ id: user.id, username: user.username, email: user.email, ts: Date.now() }));
                }
                setOnlineStatus(true);
                setAuthorized(true);
            })
            .catch((err) => {
                // If server is unreachable or 5xx, allow offline if we have a recent cached user
                const offlineGraceMs = 7 * 24 * 60 * 60 * 1000; // 7 days
                const cachedStr = localStorage.getItem("user_cached");
                let allowOffline = false;
                if (cachedStr) {
                    try {
                        const cached = JSON.parse(cachedStr);
                        if (cached?.ts && (Date.now() - cached.ts) < offlineGraceMs) {
                            allowOffline = true;
                        }
                    } catch {}
                }

                // Network errors or server down → offline allowed; explicit 401/403 → force logout
                const status = err?.response?.status;
                if (allowOffline && (!status || (status >= 500))) {
                    setOnlineStatus(false);
                    setAuthorized(true);
                } else {
                    localStorage.removeItem("token");
                    setOnlineStatus(false);
                    setAuthorized(false);
                }
            })
            .finally(() => setLoading(false));
    }, []);

    if (loading) return <LoadingScreen label="A validar sessão..." />;

    if (!authorized) return <Navigate to="/" replace />;

    return <Outlet />;
}
