import React from 'react'
import { Box, Typography, TextField, Button, Paper, Link } from '@mui/material'
import AccountCircleIcon from '@mui/icons-material/AccountCircle'
import { useNavigate } from 'react-router-dom'

const LoginPage: React.FC = () => {
  const navigate = useNavigate()

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault()
    navigate('/app')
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
              <TextField fullWidth placeholder="nome de usuário" variant="outlined" sx={{ my: 1 }} />
              <TextField fullWidth placeholder="palavra-passe" type="password" variant="outlined" sx={{ my: 1 }} />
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
