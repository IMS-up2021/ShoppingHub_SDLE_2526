import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import LoginPage from "../components/LoginPage";
import Dashboard from "../components/Dashboard";
import RegisterPage from "../components/RegisterPage";
import JoinSharedList from "../components/JoinSharedList";
import RequireAuth from "./RequireAuth";

export default function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route element={<RequireAuth />}>
        <Route path="/shared/:id" element={<JoinSharedList />} />
        <Route path="/app" element={<Dashboard />} />
      </Route>
    </Routes>
  );
}

