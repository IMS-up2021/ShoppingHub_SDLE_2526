import React, { useEffect, useState } from "react";
import {
  Box, Typography, TextField, Button, Paper, List, ListItem, Divider,
  Dialog, DialogTitle, DialogContent, DialogActions, IconButton
} from "@mui/material";
import SettingsIcon from "@mui/icons-material/Settings";
import DeleteIcon from "@mui/icons-material/Delete";
import { getLists, createList, deleteList } from "../services/listsService";
import { getItems, createItem, deleteItem } from "../services/itemsService";

const Dashboard: React.FC = () => {
  const [lists, setLists] = useState<any[]>([]);
  const [items, setItems] = useState<any[]>([]);
  const [selectedListId, setSelectedListId] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [newListOpen, setNewListOpen] = useState(false);
  const [newListName, setNewListName] = useState("");
  const [newItemOpen, setNewItemOpen] = useState(false);
  const [newItemName, setNewItemName] = useState("");
  const [newItemTarget, setNewItemTarget] = useState(1);

  /* ---------------- LOAD DATA ---------------- */
  const loadLists = async () => {
    try {
      const data = await getLists();
      setLists(data);
      if (data.length > 0 && !selectedListId) setSelectedListId(data[0].id);
    } catch (err) {
      console.error("Error loading lists:", err);
    }
  };

  const loadItems = async (listId: string) => {
    try {
      const data = await getItems(listId);
      setItems(data);
    } catch (err) {
      console.error("Error loading items:", err);
    }
  };

  useEffect(() => { loadLists(); }, []);
  useEffect(() => { if (selectedListId) loadItems(selectedListId); }, [selectedListId]);

  /* ---------------- CREATE ---------------- */
  const handleCreateList = async () => {
    if (!newListName.trim()) return;
    const created = await createList(newListName);
    setLists(prev => [...prev, created]);
    setNewListName("");
    setNewListOpen(false);
    setSelectedListId(created.id);
  };

  const handleCreateItem = async () => {
    if (!newItemName.trim() || !selectedListId) return;
    const created = await createItem(selectedListId, newItemName, newItemTarget);
    setItems(prev => [...prev, created]);
    setNewItemName("");
    setNewItemTarget(1);
    setNewItemOpen(false);
  };

  /* ---------------- DELETE ---------------- */
  const handleDeleteList = async (id: string) => {
    try {
      await deleteList(id); // Calls the API
      
      // 1. Remove the list from the sidebar
      setLists(prev => prev.filter(l => l.id !== id));
      
      // 2. If the deleted list was the one currently open on screen:
      if (selectedListId === id) {
        setSelectedListId(null); // Deselect it
        setItems([]);            // Clear the items from the view
      }
    } catch (error) {
      console.error("Error deleting list:", error);
      alert("Não foi possível deletar a lista.");
    }
  };

  const handleDeleteItem = async (id: string) => {
    try {
      await deleteItem(id);
      setItems(prev => prev.filter(it => it.id !== id));
    } catch (error) {
      console.error("Failed to delete item:", error);
      alert("Erro ao deletar item.");
    }
  };

  /* ---------------- FILTER ---------------- */
  const filteredLists = lists.filter(l => l.name.toLowerCase().includes(search));
  const filteredItems = items.filter(it => it.name.toLowerCase().includes(search));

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
          <Button variant="contained" sx={{ bgcolor: 'success.main' }}>Sincronizado</Button>
          <SettingsIcon sx={{ color: 'success.main' }} />
        </Box>
      </Box>

      {/* MAIN */}
      <Box display="flex" gap={2} p={2}>

        {/* LISTS */}
        <Paper sx={{ flex: 1, p: 2 }}>
          <Typography variant="h6" mb={2}>Minhas listas</Typography>
          <List>
            {filteredLists.map(l => (
              <ListItem key={l.id}>
                <Paper
                  onClick={() => setSelectedListId(l.id)}
                  variant="outlined"
                  sx={{
                    width: "100%",
                    p: 2,
                    cursor: "pointer",
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    bgcolor: selectedListId === l.id ? "#e6ffe6" : "#fff"
                  }}
                >
                  <span>{l.name}</span>
                  <IconButton
                    onClick={(e) => { e.stopPropagation(); handleDeleteList(l.id); }}
                    sx={{ color: 'grey.600', '&:hover': { color: 'red' } }}
                  >
                    <DeleteIcon />
                  </IconButton>
                </Paper>
              </ListItem>
            ))}
          </List>
          <Divider sx={{ my: 2 }} />
          <Button fullWidth variant="contained" sx={{ bgcolor: "success.main" }} onClick={() => setNewListOpen(true)}>
            + Adicionar nova lista
          </Button>
        </Paper>

        {/* ITEMS */}
        <Paper sx={{ flex: 2, p: 2 }}>
          {selectedListId ? (
            <>
              <Typography variant="h6" mb={2}>Itens da lista</Typography>
              <List>
                {filteredItems.map(it => (
                  <ListItem key={it.id}>
                    <Paper
                      variant="outlined"
                      sx={{ width: "100%", p: 2, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                    >
                      <span>{it.name} — {it.target_count}</span>
                      <IconButton
                        onClick={() => handleDeleteItem(it.id)}
                        sx={{ color: 'grey.600', '&:hover': { color: 'red' } }}
                      >
                        <DeleteIcon />
                      </IconButton>
                    </Paper>
                  </ListItem>
                ))}
              </List>
              <Divider sx={{ my: 2 }} />
              <Button fullWidth variant="contained" sx={{ bgcolor: "success.main" }} onClick={() => setNewItemOpen(true)}>
                + Adicionar item
              </Button>
            </>
          ) : (
            <Typography>Selecione uma lista.</Typography>
          )}
        </Paper>

      </Box>

      {/* DIALOGS */}
      <Dialog open={newListOpen} onClose={() => setNewListOpen(false)}>
        <DialogTitle>Nova lista</DialogTitle>
        <DialogContent>
          <TextField fullWidth label="Nome da lista" value={newListName} onChange={(e) => setNewListName(e.target.value)} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setNewListOpen(false)}>Cancelar</Button>
          <Button variant="contained" onClick={handleCreateList}>Criar</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={newItemOpen} onClose={() => setNewItemOpen(false)}>
        <DialogTitle>Novo item</DialogTitle>
        <DialogContent>
          <TextField fullWidth label="Nome do item" value={newItemName} onChange={(e) => setNewItemName(e.target.value)} sx={{ mb: 2 }} />
          <TextField fullWidth type="number" label="Quantidade alvo" value={newItemTarget} onChange={(e) => setNewItemTarget(Number(e.target.value))} />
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
