import React, { useEffect, useState } from "react";
import {
  Box, Typography, TextField, Button, Paper, List, ListItem, Divider,
  Dialog, DialogTitle, DialogContent, DialogActions, IconButton
} from "@mui/material";
import SettingsIcon from "@mui/icons-material/Settings";
import DeleteIcon from "@mui/icons-material/Delete";
import EditIcon from "@mui/icons-material/Edit";
import { getLists, createList, deleteList } from "../services/listsService";
import { getItems, createItem, updateItem, deleteItem } from "../services/itemsService";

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
  const [editItemOpen, setEditItemOpen] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editItemName, setEditItemName] = useState("");
  const [editItemTarget, setEditItemTarget] = useState(1);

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
    try {
      const created = await createList(newListName);
      setLists(prev => [...prev, created]);
      setNewListName("");
      setNewListOpen(false);
      setSelectedListId(created.id);
      setItems([]);
    } catch (err) {
      console.error("Error creating list:", err);
    }
  };

  const handleCreateItem = async () => {
    if (!newItemName.trim() || !selectedListId) return;
    try {
      const created = await createItem(selectedListId, newItemName, newItemTarget);
      setItems(prev => [...prev, created]);
      setNewItemName("");
      setNewItemTarget(1);
      setNewItemOpen(false);
    } catch (err) {
      console.error("Error creating item:", err);
    }
  };

  /* ---------------- UPDATE ---------------- */
  const handleOpenEdit = (item: any) => {
    setEditingItemId(item.id);
    setEditItemName(item.name);
    setEditItemTarget(item.target_count);
    setEditItemOpen(true);
  };

  const handleUpdateItem = async () => {
    if (!editingItemId || !editItemName.trim()) return;

    try {
      const updated = await updateItem(editingItemId, editItemName, editItemTarget);
      
      // Update the local state so the UI changes instantly
      setItems(prev => prev.map(item => item.id === editingItemId ? updated : item));
      
      setEditItemOpen(false);
      setEditingItemId(null);
    } catch (err) {
      console.error("Error updating item:", err);
      alert("Erro ao atualizar item.");
    }
  };

  /* ---------------- DELETE ---------------- */
  const handleDeleteList = async (id: string) => {
    try {
      await deleteList(id);
      setLists(prev => prev.filter(l => l.id !== id));
      if (selectedListId === id) {
        setSelectedListId(null);
        setItems([]);
      }
    } catch (err) {
      console.error("Error deleting list:", err);
      alert("Erro ao deletar lista.");
    }
  };

  const handleDeleteItem = async (id: string) => {
    try {
      await deleteItem(id);
      setItems(prev => prev.filter(it => it.id !== id));
    } catch (err) {
      console.error("Error deleting item:", err);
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
            placeholder="Pesquisar..."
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
              <ListItem key={l.id} disablePadding sx={{ mb: 1 }}>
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
                    bgcolor: selectedListId === l.id ? "#e6ffe6" : "#fff",
                    borderColor: selectedListId === l.id ? "success.main" : "grey.300"
                  }}
                >
                  <Typography noWrap>{l.name}</Typography>
                  <IconButton
                    onClick={(e) => { e.stopPropagation(); handleDeleteList(l.id); }}
                    size="small"
                    sx={{ color: 'grey.500', '&:hover': { color: 'red' } }}
                  >
                    <DeleteIcon fontSize="small" />
                  </IconButton>
                </Paper>
              </ListItem>
            ))}
          </List>
          <Divider sx={{ my: 2 }} />
          <Button fullWidth variant="contained" sx={{ bgcolor: "success.main" }} onClick={() => setNewListOpen(true)}>
            + Nova lista
          </Button>
        </Paper>

        {/* ITEMS */}
        <Paper sx={{ flex: 2, p: 2 }}>
          {selectedListId ? (
            <>
              <Typography variant="h6" mb={2}>Itens</Typography>
              <List>
                {filteredItems.map(it => (
                  <ListItem key={it.id} disablePadding sx={{ mb: 1 }}>
                    <Paper
                      variant="outlined"
                      sx={{ width: "100%", p: 2, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                    >
                      {/* AQUI ESTÁ A MUDANÇA: */}
                      <Typography variant="body1" fontWeight="500">
                        {it.name} - {it.target_count}
                      </Typography>
                      
                      <Box>
                        <IconButton onClick={() => handleOpenEdit(it)} sx={{ color: 'grey.500', '&:hover': { color: 'primary.main' } }}>
                          <EditIcon />
                        </IconButton>

                        <IconButton onClick={() => handleDeleteItem(it.id)} sx={{ color: 'grey.500', '&:hover': { color: 'red' } }}>
                          <DeleteIcon />
                        </IconButton>
                      </Box>
                    </Paper>
                  </ListItem>
                ))}
                {filteredItems.length === 0 && <Typography color="text.secondary">Lista vazia.</Typography>}
              </List>
              <Divider sx={{ my: 2 }} />
              <Button fullWidth variant="contained" sx={{ bgcolor: "success.main" }} onClick={() => setNewItemOpen(true)}>
                + Adicionar item
              </Button>
            </>
          ) : (
            <Box display="flex" justifyContent="center" alignItems="center" height="100%">
              <Typography color="text.secondary">Selecione uma lista.</Typography>
            </Box>
          )}
        </Paper>

      </Box>

      {/* DIALOG: NEW LIST */}
      <Dialog open={newListOpen} onClose={() => setNewListOpen(false)}>
        <DialogTitle>Nova lista</DialogTitle>
        <DialogContent>
          <TextField autoFocus margin="dense" fullWidth label="Nome" value={newListName} onChange={(e) => setNewListName(e.target.value)} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setNewListOpen(false)}>Cancelar</Button>
          <Button variant="contained" onClick={handleCreateList}>Criar</Button>
        </DialogActions>
      </Dialog>

      {/* DIALOG: NEW ITEM */}
      <Dialog open={newItemOpen} onClose={() => setNewItemOpen(false)}>
        <DialogTitle>Novo item</DialogTitle>
        <DialogContent>
          <TextField autoFocus margin="dense" fullWidth label="Nome" value={newItemName} onChange={(e) => setNewItemName(e.target.value)} sx={{ mb: 2 }} />
          <TextField fullWidth type="number" label="Qtd" value={newItemTarget} onChange={(e) => setNewItemTarget(Number(e.target.value))} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setNewItemOpen(false)}>Cancelar</Button>
          <Button variant="contained" onClick={handleCreateItem}>Adicionar</Button>
        </DialogActions>
      </Dialog>

      {/* DIALOG: EDIT ITEM */}
      <Dialog open={editItemOpen} onClose={() => setEditItemOpen(false)}>
        <DialogTitle>Editar item</DialogTitle>
        <DialogContent>
          <TextField 
            autoFocus 
            margin="dense" 
            fullWidth 
            label="Nome" 
            value={editItemName} 
            onChange={(e) => setEditItemName(e.target.value)} 
            sx={{ mb: 2 }} 
          />
          <TextField 
            fullWidth 
            type="number" 
            label="Quantidade Alvo" 
            value={editItemTarget} 
            onChange={(e) => setEditItemTarget(Number(e.target.value))} 
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditItemOpen(false)}>Cancelar</Button>
          <Button variant="contained" onClick={handleUpdateItem}>Salvar</Button>
        </DialogActions>
      </Dialog>

    </Box>
  );
};

export default Dashboard;