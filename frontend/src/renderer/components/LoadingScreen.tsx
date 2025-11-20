import { Box, CircularProgress, Typography } from "@mui/material";

export default function LoadingScreen({ label = "A carregar..." }) {
    return (
        <Box
            display="flex"
            flexDirection="column"
            alignItems="center"
            justifyContent="center"
            minHeight="100vh"
            gap={2}
        >
            <CircularProgress size={60} thickness={4} />
            <Typography variant="body1" color="text.secondary">
                {label}
            </Typography>
        </Box>
    );
}
