import { useState } from "react";
import { Box, Button, TextField, Typography, Link, Paper } from "@mui/material";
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

  const [error, setError] = useState("");

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm({ ...form, [e.target.name]: e.target.value });
    setError("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!form.username || !form.email || !form.password || !form.confirmPassword) {
      setError("Por favor, preencha todos os campos.");
      return;
    }

    if (form.password !== form.confirmPassword) {
      setError("As palavras-passe não coincidem.");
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

      // Go to dashboard
      navigate("/app");

    } catch (err: any) {
      setError(err?.response?.data?.error || "Erro ao criar conta.");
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

              {error && <Typography color="error" sx={{ mt: 1 }}>{error}</Typography>}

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
    </Box>
  );
}
