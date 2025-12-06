import { Navigate, Outlet } from "react-router-dom";
import { useEffect, useState } from "react";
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

        try {
            // Decode JWT – if invalid, it throws an error
            const user = jwtDecode(token);

            // Token is valid
            setAuthorized(true);
        } catch (error) {
            // Invalid token → logout
            localStorage.removeItem("token");
            setAuthorized(false);
        }

        setLoading(false);
    }, []);

    if (loading) return <LoadingScreen label="A validar sessão..." />;

    if (!authorized) return <Navigate to="/" replace />;

    return <Outlet />;
}
