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

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm({ ...form, [e.target.name]: e.target.value });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (form.password !== form.confirmPassword) {
      alert("As palavras-passe não coincidem.");
      return;
    }
    alert("Conta criada com sucesso!");
    navigate("/");
  };

  return (
    <Container maxWidth="xs" sx={{ display: "flex", flexDirection: "column", minHeight: "100vh", justifyContent: "center" }}>
      <Paper elevation={3} sx={{ p: 4, borderRadius: 3 }}>
        <Typography variant="h5" align="center" fontWeight="bold" gutterBottom>
          Criar Conta
        </Typography>

        <Box component="form" onSubmit={handleSubmit}>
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

          <Button type="submit" fullWidth variant="contained" sx={{ mt: 2, mb: 1 }}>
            Registar
          </Button>

          <Typography variant="body2" align="center">
            Já tem conta?{" "}
            <Link
              component="button"
              onClick={() => navigate("/")}
              underline="hover"
            >
              Entrar
            </Link>
          </Typography>
        </Box>
      </Paper>
    </Container>
  );
}
