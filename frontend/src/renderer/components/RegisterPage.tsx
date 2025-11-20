import { useState } from "react";
import { Box, Button, Container, TextField, Typography, Link, Paper } from "@mui/material";
import { useNavigate } from "react-router-dom";

export default function RegisterPage() {
  const navigate = useNavigate();
  const [form, setForm] = useState({
    name: "",
    email: "",
    password: "",
    confirmPassword: ""
  });
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm({ ...form, [e.target.name]: e.target.value });
    setError("");
    setSuccess("");
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (!form.name || !form.email || !form.password || !form.confirmPassword) {
      setError("Por favor, preencha todos os campos.");
      return;
    }

    if (form.password !== form.confirmPassword) {
      setError("As palavras-passe não coincidem.");
      return;
    }

    // Successful registration simulation
    setError("");
    setSuccess("Conta criada com sucesso!");
    setTimeout(() => navigate("/"), 1200);
  };

  return (
    <Box display="flex" alignItems="center" justifyContent="center" minHeight="100vh">
      <Box width={{ xs: "90%", sm: "440px" }} textAlign="center">
        <Paper sx={{ p: 3, borderRadius: 3, mb: 3 }}>
          <Typography variant="h4" fontWeight="700" gutterBottom>
            ShoppingHub
          </Typography>

          <Paper variant="outlined" sx={{ p: 6, borderRadius: 2, mt: 1 }}>

            <form onSubmit={handleSubmit}>
              <TextField
                fullWidth
                margin="normal"
                label="Nome"
                name="name"
                value={form.name}
                onChange={handleChange}
                required
              />
              <TextField
                fullWidth
                margin="normal"
                label="Email"
                name="email"
                type="email"
                value={form.email}
                onChange={handleChange}
                required
              />
              <TextField
                fullWidth
                margin="normal"
                label="Palavra-passe"
                name="password"
                type="password"
                value={form.password}
                onChange={handleChange}
                required
              />
              <TextField
                fullWidth
                margin="normal"
                label="Confirmar palavra-passe"
                name="confirmPassword"
                type="password"
                value={form.confirmPassword}
                onChange={handleChange}
                required
              />

              {error && (
                <Typography color="error" variant="body2" sx={{ mt: 1 }}>
                  {error}
                </Typography>
              )}

              {success && (
                <Typography color="success.main" variant="body2" sx={{ mt: 1 }}>
                  {success}
                </Typography>
              )}

              <Button type="submit" fullWidth variant="contained" sx={{ mt: 2, py: 1.2 }}>
                Registar
              </Button>
            </form>

            <Typography variant="body2" sx={{ mt: 2 }}>
              Já tem conta?{" "}
              <Link
                component="button"
                underline="hover"
                onClick={() => navigate("/")}
              >
                Entrar
              </Link>
            </Typography>
          </Paper>
        </Paper>
      </Box>
    </Box>
  );
}
