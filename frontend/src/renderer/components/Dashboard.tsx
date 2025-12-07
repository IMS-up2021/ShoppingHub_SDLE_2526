import React, { useEffect, useState } from "react";
import {
  Box, Typography, TextField, Button, Paper, List, ListItem, Divider,
  Dialog, DialogTitle, DialogContent, DialogActions, IconButton, Checkbox
} from "@mui/material";
import SettingsIcon from "@mui/icons-material/Settings";
import DeleteIcon from "@mui/icons-material/Delete";
import EditIcon from "@mui/icons-material/Edit";
import { getLists, createList, deleteList } from "../services/listsService";
import {
  getItems,
  createItem,
  deleteItem,
  updateItem,
  updateItemOwned
} from "../services/itemsService";
import { jwtDecode } from "jwt-decode";

const Dashboard: React.FC = () => {
  /* ---------------- STATE ---------------- */
  const [lists, setLists] = useState<any[]>([]);
  const [items, setItems] = useState<any[]>([]);
  const [selectedListId, setSelectedListId] = useState<string | null>(null);

  const [user, setUser] = useState<any>(null);

  const [search, setSearch] = useState("");

  // Create List State
  const [newListOpen, setNewListOpen] = useState(false);
  const [newListName, setNewListName] = useState("");

  // Create Item State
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

  // Edit Item State
  const [editItemOpen, setEditItemOpen] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editItemName, setEditItemName] = useState("");
  const [editItemTarget, setEditItemTarget] = useState(1);

  /* ---------------- LOAD DATA ---------------- */
  const loadLists = async () => {
    if (!user) return;

    try {
      const data = await getLists(user.id);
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

  useEffect(() => {
    if (user) loadLists();
  }, [user]);

  useEffect(() => {
    if (selectedListId) loadItems(selectedListId);
  }, [selectedListId]);

  /* ---------------- HANDLERS: CREATE ---------------- */
  const handleCreateList = async () => {
    if (!newListName.trim() || !user) return;
    try {
      const created = await createList(newListName, user.id);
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

  /* ---------------- HANDLERS: EDIT ---------------- */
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
      // Update local state immediately
      setItems(prev => prev.map(item => item.id === editingItemId ? updated : item));
      setEditItemOpen(false);
      setEditingItemId(null);
    } catch (err) {
      console.error("Error updating item:", err);
      alert("Erro ao atualizar item.");
    }
  };

  /* ---------------- HANDLERS: DELETE ---------------- */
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

  /* ---------------- HANDLERS: TOGGLE ACQUIRED ---------------- */
  const handleToggleItem = async (item: any) => {
    const isAcquired = item.owned_count >= item.target_count;
    const newOwnedCount = isAcquired ? 0 : item.target_count;

    try {
      setItems(prev => prev.map(it =>
        it.id === item.id
          ? { ...it, owned_count: newOwnedCount }
          : it
      ));
      await updateItemOwned(item.id, newOwnedCount);

    } catch (err) {
      console.error("Error toggling item:", err);
      loadItems(selectedListId!);
    }
  };

  /* ---------------- FILTER ---------------- */
  const filteredLists = lists.filter(l =>
    (l.name || "").toLowerCase().includes(search)
  );

  const filteredItems = items.filter(it =>
    (it.name || "").toLowerCase().includes(search)
  );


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

      {/* MAIN CONTENT */}
      <Box display="flex" gap={2} p={2} flex={1}>

        {/* --- LISTS PANEL --- */}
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
                  <Typography noWrap fontWeight={selectedListId === l.id ? "bold" : "normal"}>
                    {l.name}
                  </Typography>
                  <IconButton
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteList(l.id);
                    }}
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

        {/* --- ITEMS PANEL --- */}
        <Paper sx={{ flex: 2, p: 2 }}>
          {selectedListId ? (
            <>
              <Typography variant="h6" mb={2}>Itens</Typography>
              <List>
                {filteredItems.map(it => {
                  const isAcquired = it.owned_count >= it.target_count;
                  return (
                    <ListItem key={it.id} disablePadding sx={{ mb: 1 }}>
                      <Paper
                        variant="outlined"
                        sx={{
                          width: "100%",
                          p: 1.5,
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          bgcolor: isAcquired ? "#f9f9f9" : "#fff",
                          borderColor: isAcquired ? "grey.300" : "grey.400"
                        }}
                      >
                        <Box display="flex" alignItems="center" gap={1}>
                          <Checkbox
                            checked={isAcquired}
                            onChange={() => handleToggleItem(it)}
                            color="success"
                          />
                          <Typography
                            variant="body1"
                            sx={{
                              textDecoration: isAcquired ? 'line-through' : 'none',
                              color: isAcquired ? 'text.secondary' : 'text.primary',
                              fontWeight: isAcquired ? 'normal' : '500'
                            }}
                          >
                            {/* REQUESTED FORMAT: NOME - QUANT */}
                            {it.name} - {it.target_count}
                          </Typography>
                        </Box>

                        <Box>
                          <IconButton
                            onClick={() => handleOpenEdit(it)}
                            sx={{ color: 'grey.500', '&:hover': { color: 'primary.main' } }}
                          >
                            <EditIcon />
                          </IconButton>

                          <IconButton
                            onClick={() => handleDeleteItem(it.id)}
                            sx={{ color: 'grey.500', '&:hover': { color: 'red' } }}
                          >
                            <DeleteIcon />
                          </IconButton>
                        </Box>
                      </Paper>
                    </ListItem>
                  );
                })}
                {filteredItems.length === 0 && (
                  <Typography color="text.secondary" align="center" mt={4}>
                    Esta lista está vazia. Adicione um item abaixo.
                  </Typography>
                )}
              </List>
              <Divider sx={{ my: 2 }} />
              <Button fullWidth variant="contained" sx={{ bgcolor: "success.main" }} onClick={() => setNewItemOpen(true)}>
                + Adicionar item
              </Button>
            </>
          ) : (
            <Box display="flex" justifyContent="center" alignItems="center" height="100%">
              <Typography color="text.secondary">Selecione uma lista para ver os itens.</Typography>
            </Box>
          )}
        </Paper>

      </Box>

      {/* --- DIALOGS --- */}

      {/* 1. New List */}
      <Dialog open={newListOpen} onClose={() => setNewListOpen(false)}>
        <DialogTitle>Nova lista</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus margin="dense" fullWidth label="Nome da lista"
            value={newListName} onChange={(e) => setNewListName(e.target.value)}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setNewListOpen(false)}>Cancelar</Button>
          <Button variant="contained" onClick={handleCreateList}>Criar</Button>
        </DialogActions>
      </Dialog>

      {/* 2. New Item */}
      <Dialog open={newItemOpen} onClose={() => setNewItemOpen(false)}>
        <DialogTitle>Novo item</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus margin="dense" fullWidth label="Nome do item"
            value={newItemName} onChange={(e) => setNewItemName(e.target.value)}
            sx={{ mb: 2 }}
          />
          <TextField
            fullWidth type="number" label="Quantidade Alvo"
            value={newItemTarget} onChange={(e) => setNewItemTarget(Number(e.target.value))}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setNewItemOpen(false)}>Cancelar</Button>
          <Button variant="contained" onClick={handleCreateItem}>Adicionar</Button>
        </DialogActions>
      </Dialog>

      {/* 3. Edit Item */}
      <Dialog open={editItemOpen} onClose={() => setEditItemOpen(false)}>
        <DialogTitle>Editar item</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus margin="dense" fullWidth label="Nome do item"
            value={editItemName} onChange={(e) => setEditItemName(e.target.value)}
            sx={{ mb: 2 }}
          />
          <TextField
            fullWidth type="number" label="Quantidade Alvo"
            value={editItemTarget} onChange={(e) => setEditItemTarget(Number(e.target.value))}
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