import React, { useEffect, useState } from 'react'
import { Box, Typography, TextField, Button, Paper, Link, Snackbar, Alert } from '@mui/material'
import AccountCircleIcon from '@mui/icons-material/AccountCircle'
import { useLocation, useNavigate } from 'react-router-dom'
import axios from 'axios'
import { clearLocalDb } from '@/db/localDb'

const LoginPage: React.FC = () => {
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' | 'info' }>(
    { open: false, message: '', severity: 'info' }
  )

  const showToast = (message: string, severity: 'success' | 'error' | 'info' = 'info') => {
    setToast({ open: true, message, severity })
  }

  // Visiting the login page acts as a logout: drop any stale auth so /shared/:id cannot auto-join.
  useEffect(() => {
    localStorage.removeItem('token')
    localStorage.removeItem('user_id')
    localStorage.removeItem('user_cached')
  }, [])

  useEffect(() => {
    if (location.state?.message) {
      showToast(location.state.message as string, 'info')
    }
  }, [location.state])

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()

    try {
      const res = await axios.post(`${import.meta.env.VITE_API_URL}/api/login`, {
        email,
        password
      });

      // Clear local DB to avoid cross-user data
      clearLocalDb()

      // Save token
      localStorage.setItem("token", res.data.token)

      showToast('Sessão iniciada com sucesso. Redirecionando.', 'success')

      // Give the toast a moment to show before redirecting
      setTimeout(() => navigate('/app'), 700)

    } catch (err: any) {
      showToast('Credenciais inválidas. Tente novamente.', 'error')
    }
  }

  return (
    <>
      <Box display="flex" flexDirection="column" alignItems="center" justifyContent="center" minHeight="100vh">
        <Box width={{ xs: "90%", sm: "440px" }} display="flex" alignItems="center" justifyContent="space-between" p={2} sx={{ bgcolor: 'white', borderRadius: 2, m: 2 }} textAlign="center">
          <Paper sx={{ p: 3, borderRadius: 3, mb: 3 }}>
            <Typography variant="h4" fontWeight="700" gutterBottom>ShoppingHub</Typography>

            <Paper variant="outlined" sx={{ p: 6, borderRadius: 2, mt: 1 }}>
              <AccountCircleIcon sx={{ fontSize: 56, color: 'grey.600', mb: 1 }} />

              <form onSubmit={handleLogin}>
                <TextField
                  fullWidth
                  label="Email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  variant="outlined"
                  sx={{ my: 1 }}
                />

                <TextField
                  fullWidth
                  label="Palavra-passe"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  variant="outlined"
                  sx={{ my: 1 }}
                />

                <Button type="submit" fullWidth variant="contained" sx={{ mt: 2, py: 1.2 }}>
                  Entrar
                </Button>
              </form>

              <Typography variant="body2" sx={{ mt: 2 }}>
                Ainda não tem conta?{" "}
                <Link component="button" underline="hover" onClick={() => navigate("/register")}>
                  Registe-se aqui
                </Link>
              </Typography>
            </Paper>
          </Paper>
        </Box>
      </Box>
      <Snackbar
        open={toast.open}
        autoHideDuration={1600}
        onClose={() => setToast((prev) => ({ ...prev, open: false }))}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      >
        <Alert
          onClose={() => setToast((prev) => ({ ...prev, open: false }))}
          severity={toast.severity}
          variant="filled"
          sx={{ width: '100%' }}
        >
          {toast.message}
        </Alert>
      </Snackbar>
    </>
  );
}

export default LoginPage
