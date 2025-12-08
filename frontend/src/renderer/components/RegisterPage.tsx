import { useEffect, useState } from "react";
import { Alert, Box, Button, TextField, Typography, Link, Paper, Snackbar } from "@mui/material";
import AccountCircleIcon from '@mui/icons-material/AccountCircle'
import { useNavigate } from "react-router-dom";
import axios from "axios";
import { clearLocalDb } from '@/db/localDb'

export default function RegisterPage() {
  const navigate = useNavigate();

  const [form, setForm] = useState({
    username: "",
    email: "",
    password: "",
    confirmPassword: ""
  });

  const [toast, setToast] = useState<{ open: boolean; message: string; severity: "success" | "error" | "info" }>(
    { open: false, message: "", severity: "info" }
  );

  const showToast = (message: string, severity: "success" | "error" | "info" = "info") => {
    setToast({ open: true, message, severity });
  };

  // Landing on register should behave like logout: drop any existing auth/cache.
  useEffect(() => {
    localStorage.removeItem("token");
    localStorage.removeItem("user_id");
    localStorage.removeItem("user_cached");
  }, []);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm({ ...form, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!form.username || !form.email || !form.password || !form.confirmPassword) {
      showToast("Por favor, preencha todos os campos.", "error");
      return;
    }

    if (form.password !== form.confirmPassword) {
      showToast("As palavras-passe não coincidem.", "error");
      return;
    }

    try {
      const res = await axios.post(`${import.meta.env.VITE_API_URL}/api/register`, {
        username: form.username,
        email: form.email,
        password: form.password
      });

      // Clear local DB to avoid leftover data
      clearLocalDb()

      // Save token from backend auto-login
      localStorage.setItem("token", res.data.token);

      showToast("Conta criada com sucesso. Redirecionando.", "success");

      // Give the toast a moment to display before redirecting
      setTimeout(() => navigate("/app"), 700);

    } catch (err: any) {
      const message = err?.response?.data?.error || "Erro ao criar conta.";
      showToast(message, "error");
    }
  };

  return (
    <Box display="flex" alignItems="center" justifyContent="center" minHeight="100vh">
      <Box width={{ xs: "90%", sm: "440px" }} textAlign="center">
        <Paper sx={{ p: 3, borderRadius: 3, mb: 3 }}>
          <Typography variant="h4" fontWeight="700" gutterBottom>
            ShoppingHub
          </Typography>

          <Paper variant="outlined" sx={{ p: 6, borderRadius: 2, mt: 1 }}>
            <AccountCircleIcon sx={{ fontSize: 56, color: 'grey.600', mb: 1 }} />
            <form onSubmit={handleSubmit}>

              <TextField
                fullWidth
                margin="normal"
                label="Nome de utilizador"
                name="username"
                value={form.username}
                onChange={handleChange}
              />

              <TextField
                fullWidth
                margin="normal"
                label="Email"
                name="email"
                type="email"
                value={form.email}
                onChange={handleChange}
              />

              <TextField
                fullWidth
                margin="normal"
                label="Palavra-passe"
                name="password"
                type="password"
                value={form.password}
                onChange={handleChange}
              />

              <TextField
                fullWidth
                margin="normal"
                label="Confirmar palavra-passe"
                name="confirmPassword"
                type="password"
                value={form.confirmPassword}
                onChange={handleChange}
              />

              <Button type="submit" fullWidth variant="contained" sx={{ mt: 2, py: 1.2 }}>
                Registar
              </Button>
            </form>

            <Typography variant="body2" sx={{ mt: 2 }}>
              Já tem conta?{" "}
              <Link component="button" onClick={() => navigate("/")}>Entrar</Link>
            </Typography>
          </Paper>
        </Paper>
      </Box>
      <Snackbar
        open={toast.open}
        autoHideDuration={1600}
        onClose={() => setToast((prev) => ({ ...prev, open: false }))}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
      >
        <Alert
          onClose={() => setToast((prev) => ({ ...prev, open: false }))}
          severity={toast.severity}
          variant="filled"
          sx={{ width: "100%" }}
        >
          {toast.message}
        </Alert>
      </Snackbar>
    </Box>
  );
}
