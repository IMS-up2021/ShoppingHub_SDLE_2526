import React, { useState } from 'react'
import { Box, Typography, TextField, Button, Paper, Link } from '@mui/material'
import AccountCircleIcon from '@mui/icons-material/AccountCircle'
import { useNavigate } from 'react-router-dom'

const LoginPage: React.FC = () => {
  const navigate = useNavigate()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')

  // Simulated login function
  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault()

    if (username === 'admin' && password === '1234') {
      localStorage.setItem('user', username)
      navigate('/app')
    } else {
      setError('Credenciais inválidas. Tente novamente.')
    }
  }

  return (
    <Box display="flex" alignItems="center" justifyContent="center" minHeight="100vh">
      <Box width="440px" textAlign="center">
        <Paper sx={{ p: 3, borderRadius: 3, mb: 3 }}>
          <Typography variant="h4" fontWeight="700" gutterBottom>
            ShoppingHub
          </Typography>

          <Paper variant="outlined" sx={{ p: 6, borderRadius: 2, mt: 1 }}>
            <AccountCircleIcon sx={{ fontSize: 56, color: 'grey.600', mb: 1 }} />

            <form onSubmit={handleLogin}>
              <TextField
                fullWidth
                label="Nome de usuário"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                variant="outlined"
                sx={{ my: 1 }}
                autoComplete="username"
              />
              <TextField
                fullWidth
                label="Palavra-passe"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                variant="outlined"
                sx={{ my: 1 }}
                autoComplete="current-password"
              />

              {error && (
                <Typography color="error" variant="body2" sx={{ mt: 1 }}>
                  {error}
                </Typography>
              )}
              <Button type="submit" fullWidth variant="contained" sx={{ mt: 2, py: 1.2 }}>
                Entrar
              </Button>
            </form>
            
            <Typography variant="body2" sx={{ mt: 2 }}>
              Ainda não tem conta?{' '}
              <Link component="button" underline="hover" onClick={() => navigate("/register")}>
                Registe-se aqui
              </Link>
            </Typography>
          </Paper>
        </Paper>
      </Box>
    </Box>
  )
}

export default LoginPage
