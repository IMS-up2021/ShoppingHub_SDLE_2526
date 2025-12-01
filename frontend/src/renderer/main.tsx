import React from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { CssBaseline, ThemeProvider } from '@mui/material'
import AppRoutes from './routes/AppRoutes'
import theme from './theme'
import './index.css'
import { getLocalDb, isDbAccessible } from './db/localDb'

// Initialize local DB on app boot and log accessibility
void (async () => {
  try {
    await getLocalDb();
    console.log(`Local DB accessible: ${isDbAccessible()}`)
  } catch (err) {
    console.error('Local DB init failed:', err)
  }
})();

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <AppRoutes />
      </ThemeProvider>
    </BrowserRouter>
  </React.StrictMode>
)