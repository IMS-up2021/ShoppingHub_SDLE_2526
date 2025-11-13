import React from 'react'
import {
  Box, Typography, TextField, Button, Paper, List, ListItem, ListItemText, Divider
} from '@mui/material'
import SettingsIcon from '@mui/icons-material/Settings'

const Dashboard: React.FC = () => {
  const lists = ['Compras Semanais', 'Festa Aniversário']
  const items = [
    'Leite — 2L ×1',
    'Pão — 1 pacote',
    'Frutas — 5 unidades'
  ]

  return (
    <Box display="flex" flexDirection="column" minHeight="100vh">
      <Box display="flex" alignItems="center" justifyContent="space-between" p={2} sx={{ bgcolor: 'white', borderRadius: 2, m: 2 }}>
        <Typography variant="h5" fontWeight="700">ShoppingHub</Typography>
        <Box display="flex" alignItems="center" gap={2}>
          <TextField size="small" placeholder="Pesquisar listas, itens..." />
          <Button variant="contained" sx={{ bgcolor: 'success.main', textTransform: 'none' }}>
            Sincronizado (online)
          </Button>
          <SettingsIcon sx={{ color: 'success.main' }} />
        </Box>
      </Box>

      <Box display="flex" gap={2} p={2}>
        <Paper sx={{ flex: 1, p: 2, borderRadius: 2 }}>
          <Typography variant="h6" mb={2}>Minhas listas</Typography>
          <List>
            {lists.map((l) => (
              <ListItem key={l} sx={{ my: 1, borderRadius: 1, bgcolor: '#fff', boxShadow: 'none' }}>
                <Paper variant="outlined" sx={{ width: '100%', p: 2 }}>{l}</Paper>
              </ListItem>
            ))}
          </List>
          <Divider sx={{ my: 2 }} />
          <Button fullWidth variant="contained" sx={{ bgcolor: 'success.main', textTransform: 'none' }}>
            + Adicionar nova lista
          </Button>
        </Paper>

        <Paper sx={{ flex: 2, p: 2, borderRadius: 2 }}>
          <Typography variant="h6" mb={2}>Compras Semanais</Typography>
          <List>
            {items.map((it) => (
              <ListItem key={it} sx={{ my: 1 }}>
                <Paper variant="outlined" sx={{ width: '100%', p: 2 }}>{it}</Paper>
              </ListItem>
            ))}
          </List>
          <Divider sx={{ my: 2 }} />
          <Button fullWidth variant="contained" sx={{ bgcolor: 'success.main', textTransform: 'none' }}>
            + Adicionar à lista
          </Button>
        </Paper>
      </Box>
    </Box>
  )
}

export default Dashboard
