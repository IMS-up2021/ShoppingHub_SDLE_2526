import React, { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Alert, Snackbar } from "@mui/material";
import { shareList } from "../services/sharingService";

const JoinSharedList: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const hasRun = useRef(false);
  const [toast, setToast] = useState<{ open: boolean; message: string; severity: "success" | "error" | "info" }>({
    open: false,
    message: "",
    severity: "info",
  });

  const showToast = (message: string, severity: "success" | "error" | "info" = "info") => {
    setToast({ open: true, message, severity });
  };

  useEffect(() => {
    // Prevent double execution in React Strict Mode (dev)
    if (hasRun.current) return;
    hasRun.current = true;

    const run = async () => {
      // No id, nothing to do
      if (!id) {
        navigate("/app", { replace: true });
        return;
      }

      const token = localStorage.getItem("token");
      if (!token) {
        // Not logged in: send to login, do not attempt join
        navigate("/", { replace: true, state: { message: "Faça login para entrar na lista compartilhada." } });
        return;
      }

      try {
        const res = await shareList(id);
        const message = res?.message || "Juntou-se à lista com sucesso.";
        showToast(message, "success");
      } catch (err: any) {
        const message = err?.response?.data?.error || err?.message || "Erro ao juntar à lista.";
        showToast(message, "error");
      }

      // Give the toast a moment to render before redirecting
      setTimeout(() => navigate("/app", { replace: true }), 900);
    };

    void run();
  }, [id, navigate]);

  return (
    <Snackbar
      open={toast.open}
      autoHideDuration={1600}
      onClose={() => setToast((prev) => ({ ...prev, open: false }))}
      anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
    >
      <Alert
        onClose={() => setToast((prev) => ({ ...prev, open: false }))}
        severity={toast.severity}
        variant="filled"
        sx={{ width: "100%" }}
      >
        {toast.message}
      </Alert>
    </Snackbar>
  );
};

export default JoinSharedList;
