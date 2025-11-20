import { Navigate, Outlet } from "react-router-dom";
import { useEffect, useState } from "react";
import axios from "axios";
import LoadingScreen from "../components/LoadingScreen";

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
            .then(() => setAuthorized(true))
            .catch(() => {
                localStorage.removeItem("token");
                setAuthorized(false);
            })
            .finally(() => setLoading(false));
    }, []);

    if (loading) return <LoadingScreen label="A validar sessão..." />;

    if (!authorized) return <Navigate to="/" replace />;

    return <Outlet />;
}
