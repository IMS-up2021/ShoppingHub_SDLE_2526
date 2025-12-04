import { createTheme } from '@mui/material/styles'

const theme = createTheme({
    palette: {
        primary: { main: '#4caf50' },
        success: { main: '#7fc48f' },
        error: { main: '#f44336' },
        warning: { main: '#ff9800' },
        background: { default: '#f5f5f5' },
        text: { primary: '#374151' }
    },
    shape: { borderRadius: 12 },
    components: {
        MuiPaper: {
            defaultProps: { elevation: 2 }
        }
    }
})

export default theme
