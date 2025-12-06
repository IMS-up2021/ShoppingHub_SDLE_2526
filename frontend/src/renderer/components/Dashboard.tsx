import React, { useEffect, useState } from "react";
import {
  Box, Typography, TextField, Button, Paper, List, ListItem, Divider,
  Dialog, DialogTitle, DialogContent, DialogActions
} from "@mui/material";
import SettingsIcon from "@mui/icons-material/Settings";
import { getLists, createList } from "../services/listsService";
import { getItems, createItem } from "../services/itemsService";
import { jwtDecode } from "jwt-decode";

const Dashboard: React.FC = () => {
  const [lists, setLists] = useState<any[]>([]);
  const [items, setItems] = useState<any[]>([]);
  const [selectedListId, setSelectedListId] = useState<string | null>(null);

  const [user, setUser] = useState<any>(null);

  // SEARCH
  const [search, setSearch] = useState("");

  // Dialogs
  const [newListOpen, setNewListOpen] = useState(false);
  const [newListName, setNewListName] = useState("");

  const [newItemOpen, setNewItemOpen] = useState(false);
  const [newItemName, setNewItemName] = useState("");
  const [newItemTarget, setNewItemTarget] = useState(1);

  /** Load User From Token */
  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) return;

    const decoded = jwtDecode(token);
    setUser(decoded);
  }, []);

  /** Load Lists */
  const loadLists = async () => {
    if (!user) return;

    try {
      const data = await getLists(user.id);
      setLists(data);

      if (data.length > 0 && !selectedListId) {
        setSelectedListId(data[0].id);
      }
    } catch (err) {
      console.error("Error loading lists:", err);
    }
  };

  /** Load Items */
  const loadItems = async (listId: string) => {
    try {
      const data = await getItems(listId);
      setItems(data);
    } catch (err) {
      console.error("Error loading items:", err);
    }
  };

  useEffect(() => {
    if (user) loadLists();
  }, [user]);

  useEffect(() => {
    if (selectedListId) loadItems(selectedListId);
  }, [selectedListId]);

  /** Create List */
  const handleCreateList = async () => {
    if (!newListName.trim() || !user) return;

    await createList(newListName, user.id);
    setNewListName("");
    setNewListOpen(false);
    await loadLists();
  };

  /** Create Item */
  const handleCreateItem = async () => {
    if (!newItemName.trim() || !selectedListId) return;

    await createItem(selectedListId, newItemName, newItemTarget);
    setNewItemName("");
    setNewItemTarget(1);
    setNewItemOpen(false);
    await loadItems(selectedListId);
  };

  /** FILTERING */
  const filteredLists = lists.filter((l) =>
    l.name.toLowerCase().includes(search)
  );

  const filteredItems = items.filter((it) =>
    it.name.toLowerCase().includes(search)
  );

  return (
    <Box display="flex" flexDirection="column" minHeight="100vh">

      {/* HEADER */}
      <Box display="flex" alignItems="center" justifyContent="space-between" p={2} sx={{ bgcolor: 'white', borderRadius: 2, m: 2 }}>
        <Typography variant="h5" fontWeight="700">ShoppingHub</Typography>

        <Box display="flex" alignItems="center" gap={2}>
          <TextField
            size="small"
            placeholder="Pesquisar listas, itens..."
            value={search}
            onChange={(e) => setSearch(e.target.value.toLowerCase())}
          />
          <Button variant="contained" sx={{ bgcolor: 'success.main' }}>
            Sincronizado
          </Button>
          <SettingsIcon sx={{ color: 'success.main' }} />
        </Box>
      </Box>

      {/* MAIN LAYOUT */}
      <Box display="flex" gap={2} p={2} className="main_container">

        {/* LISTS PANEL */}
        <Paper sx={{ flex: 1, p: 2 }}>
          <Typography variant="h6" mb={2}>Minhas listas</Typography>

          <List>
            {filteredLists.map((l) => (
              <ListItem
                key={l.id}
                onClick={() => setSelectedListId(l.id)}
                sx={{ cursor: "pointer" }}
              >
                <Paper
                  variant="outlined"
                  sx={{
                    width: "100%", p: 2,
                    bgcolor: selectedListId === l.id ? "#e6ffe6" : "#fff",
                  }}
                >
                  {l.name}
                </Paper>
              </ListItem>
            ))}
          </List>

          <Divider sx={{ my: 2 }} />

          <Button
            fullWidth
            variant="contained"
            sx={{ bgcolor: "success.main" }}
            onClick={() => setNewListOpen(true)}
          >
            + Adicionar nova lista
          </Button>
        </Paper>

        {/* ITEMS PANEL */}
        <Paper sx={{ flex: 2, p: 2 }}>
          {selectedListId ? (
            <>
              <Typography variant="h6" mb={2}>Itens da lista</Typography>

              <List>
                {filteredItems.map((it) => (
                  <ListItem key={it.id}>
                    <Paper variant="outlined" sx={{ width: "100%", p: 2 }}>
                      {it.name} — {it.target_count}
                    </Paper>
                  </ListItem>
                ))}
              </List>

              <Divider sx={{ my: 2 }} />

              <Button
                fullWidth
                variant="contained"
                sx={{ bgcolor: "success.main" }}
                onClick={() => setNewItemOpen(true)}
              >
                + Adicionar item
              </Button>
            </>
          ) : (
            <Typography>Selecione uma lista.</Typography>
          )}
        </Paper>

      </Box>

      {/* NEW LIST DIALOG */}
      <Dialog open={newListOpen} onClose={() => setNewListOpen(false)}>
        <DialogTitle>Nova lista</DialogTitle>
        <DialogContent>
          <TextField
            fullWidth
            label="Nome da lista"
            value={newListName}
            onChange={(e) => setNewListName(e.target.value)}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setNewListOpen(false)}>Cancelar</Button>
          <Button variant="contained" onClick={handleCreateList}>Criar</Button>
        </DialogActions>
      </Dialog>

      {/* NEW ITEM DIALOG */}
      <Dialog open={newItemOpen} onClose={() => setNewItemOpen(false)}>
        <DialogTitle>Novo item</DialogTitle>
        <DialogContent>
          <TextField
            fullWidth
            label="Nome do item"
            value={newItemName}
            onChange={(e) => setNewItemName(e.target.value)}
            sx={{ mb: 2 }}
          />
          <TextField
            fullWidth
            type="number"
            label="Quantidade alvo"
            value={newItemTarget}
            onChange={(e) => setNewItemTarget(Number(e.target.value))}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setNewItemOpen(false)}>Cancelar</Button>
          <Button variant="contained" onClick={handleCreateItem}>Adicionar</Button>
        </DialogActions>
      </Dialog>

    </Box>
  );
};

export default Dashboard;
