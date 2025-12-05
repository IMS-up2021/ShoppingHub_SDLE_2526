import React, { useEffect, useRef, useState } from "react";
import {
  Box, Typography, TextField, Button, Paper, List, ListItem, Divider,
  Dialog, DialogTitle, DialogContent, DialogActions, IconButton, Checkbox
} from "@mui/material";
import SettingsIcon from "@mui/icons-material/Settings";
import DeleteIcon from "@mui/icons-material/Delete";
import EditIcon from "@mui/icons-material/Edit";
import { getLists, createList, deleteList, upsertServerList } from "../services/listsService";
import { getItems, createItem, deleteItem, updateItem, updateItemOwned, upsertServerItem } from "../services/itemsService";
import { getLocalDb, getLocalListsTable, getLocalItemsFromList, 
  createLocalList, createLocalItem, 
  upsertLocalList, upsertLocalItem, upsertLocalListUser, 
  deleteLocalList, deleteLocalItem, 
  markDeletedLocalList, markDeletedLocalItem, 
  updateLocalItem, updateLocalList } from "../db/localDb";
import { getServerUserData, getLocalUserData, getServerUser } from "../services/userService";
import { getOnlineStatus, setOnlineStatus } from "../services/onlineStatus";

const SYNC_INTERVAL_MS = 60000; // predefined periodic sync interval


const Dashboard: React.FC = () => {
  const [onlineUI, setOnlineUI] = useState<boolean>(getOnlineStatus());
  const [syncedUI, setSyncedUI] = useState<boolean>(true);

  const [lists, setLists] = useState<any[]>([]);
  const [items, setItems] = useState<any[]>([]);
  const [selectedListId, setSelectedListId] = useState<string | null>(null);

  const [search, setSearch] = useState("");

  // Create List State
  const [newListOpen, setNewListOpen] = useState(false);
  const [newListName, setNewListName] = useState("");

  // Create Item State
  const [newItemOpen, setNewItemOpen] = useState(false);
  const [newItemName, setNewItemName] = useState("");
  const [newItemOwned, setNewItemOwned] = useState(0);
  const [newItemTarget, setNewItemTarget] = useState(1);

  // Edit Item State
  const [editItemOpen, setEditItemOpen] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editItemName, setEditItemName] = useState("");
  const [editItemOwned, setEditItemOwned] = useState(0);
  const [editItemTarget, setEditItemTarget] = useState(1);

  const trySync = async () => {
    // prevent overlapping syncs
    // (button clicks or interval won't stack)
    if ((trySync as any)._busy) return;
    (trySync as any)._busy = true;
    try {
      const token = localStorage.getItem("token");
      if (!token) throw new Error("No auth token");

      // Try to reach server using an authenticated endpoint
      await getServerUser();

      // If it worked, set online and sync
      await setOnlineStatus(true);
      await setOnlineUI(true);
      await syncDbs();
      await loadLists();

      if (selectedListId) await loadItems(selectedListId);

    } catch (err) {
      console.error("trySync failed:", err);
      setOnlineStatus(false);
      setOnlineUI(false);
    } finally {
      (trySync as any)._busy = false;
    }
  };

  const syncDbs = async () => {
    try {

      const isOnline = getOnlineStatus();
        
      if(!isOnline) {
        setOnlineUI(false);
        return;
      }

      let serverData = await getServerUserData();
        
        
      let localData = await getLocalUserData();

      // Build maps for quick lookup
      const serverListsMap = new Map<string, any>(serverData!.allLists.map((l: any) => [l.id, l]));
      const localListsMap = new Map<string, any>(localData.allLists.map((l: any) => [l.id, l]));
      const serverItemsMap = new Map<string, any>(serverData!.allItems.map((i: any) => [i.id, i]));
      const localItemsMap = new Map<string, any>(localData.allItems.map((i: any) => [i.id, i]));

      // Ensure DB is initialized before local mutations
      await getLocalDb();

      // Lists: apply merge with special rule when missing on server
      const listIds = new Set<string>([...localListsMap.keys(), ...serverListsMap.keys()]);
      for (const id of listIds) {
        const localList = localListsMap.get(id);
        const serverList = serverListsMap.get(id);

        if (localList && !serverList) {
          // Only add to server if locally marked as 'created'; else delete locally
          if ((localList.sync_status ?? '').toLowerCase() === 'created') {
            await upsertServerList(localList);
            await upsertLocalList(localList); // will mark as synced
          } else {
            await deleteLocalList(id);
          }
          continue;
        }

        if (!localList && serverList) {
          await upsertLocalList(serverList);
          continue;
        }

        if (localList && serverList) {

          // last-write-wins
          const ua = localList.updated_at ? Date.parse(localList.updated_at) : -1;
          const ub = serverList.updated_at ? Date.parse(serverList.updated_at) : -1;
          const newer = ub >= ua ? serverList : localList;

          if (newer === localList) {
            const status = String(localList.sync_status || '').toLowerCase();
            if (status === 'deleted') {
              await deleteLocalList(id);
              try {
                await deleteList(id);
              } catch (_) {
                // ignore if already deleted on server
              }
              continue;
            }
          }
          await upsertLocalList(newer);
          await upsertServerList(newer);
        }
      }

      // Ensure local list_users has memberships for shared lists from server
      for (const shared of serverData!.sharedLists) {
        await upsertLocalListUser({ list_id: shared.id, user_id: serverData!.userId });
      }

      // Items: apply merge with special rule when missing on server
      const itemIds = new Set<string>([...localItemsMap.keys(), ...serverItemsMap.keys()]);
      for (const id of itemIds) {
        const localItem = localItemsMap.get(id);
        const serverItem = serverItemsMap.get(id);

        if (localItem && !serverItem) {
          if ((localItem.sync_status ?? '').toLowerCase() === 'created') {
            await upsertServerItem(localItem);
            await upsertLocalItem(localItem); // mark as synced
          } else {
            await deleteLocalItem(id);
          }
          continue;
        }

        if (!localItem && serverItem) {
          await upsertLocalItem(serverItem);
          continue;
        }

        if (localItem && serverItem) {
          const ua = localItem.updated_at ? Date.parse(localItem.updated_at) : -1;
          const ub = serverItem.updated_at ? Date.parse(serverItem.updated_at) : -1;
          const newer = ub >= ua ? serverItem : localItem;

            if (newer === localItem) {
            const status = String(localItem.sync_status || '').toLowerCase();
            if (status === 'deleted') {
              await deleteLocalItem(id);
              try {
              await deleteItem(id);
              } catch (_) {
              // ignore if already deleted on server
              }
              continue;
            }
            }
          await upsertLocalItem(newer);
          await upsertServerItem(newer);
        }
      }

      setSyncedUI(true);
      

    } catch (err) {
      console.error("Failed to retrieve user data:", err);
    }

  };

  /** Load Lists */
  const loadLists = async () => {
    try {
      await getLocalDb();
      const localLists = getLocalListsTable();
      setLists(localLists);

      if (localLists.length > 0 && !selectedListId) {
        setSelectedListId(localLists[0].id);
      }

      if (selectedListId && localLists.length > 0) {
        const exists = localLists.some((l) => l.id === selectedListId);
        if (!exists) {
          setSelectedListId(localLists[0].id);
        }
      }

    } catch (localErr) {
      console.error("Error loading lists from local DB:", localErr);
    }
  
  };

  const loadItems = async (listId: string) => {
    try {
      await getLocalDb();
      const localItems = getLocalItemsFromList(listId);
      setItems(localItems);
    } catch (localErr) {
      console.error("Error loading items from local DB:", localErr);
    }
  };

  // Initial load: run once on mount to sync and load lists
  useEffect(() => {
    (async () => {
      await syncDbs();
      await loadLists();
    })();
  }, []);

  // Whenever selected list changes, load its items
  useEffect(() => {
    (async () => {
      if (selectedListId) {
        await loadItems(selectedListId);
      }
    })();
  }, [selectedListId]);

  // Periodic sync when online only
  useEffect(() => {
    const id = setInterval(() => {
      if (!getOnlineStatus()) return;
      void trySync();
    }, SYNC_INTERVAL_MS);
    return () => clearInterval(id);
  }, []);


  /* ---------------- HANDLERS: CREATE ---------------- */
  const handleCreateList = async () => {
    if (!newListName.trim()) return;
    try {
      const created = await createLocalList(newListName);
      setNewListName("");
      setNewListOpen(false);
      await loadLists();
      setSelectedListId(created);
      setItems([]);
      setSyncedUI(false);
    } catch (err) {
      console.error("Error creating list:", err);
    }

  };

  const handleCreateItem = async () => {
    if (!newItemName.trim() || !selectedListId) return;
    try {
      await createLocalItem(selectedListId, newItemName, newItemOwned, newItemTarget);
      setNewItemName("");
      setNewItemOwned(0);
      setNewItemTarget(1);
      setNewItemOpen(false);
      await loadItems(selectedListId);
      setSyncedUI(false);
    } catch (err) {
      console.error("Error creating item:", err);
    }
  };

  /* ---------------- HANDLERS: EDIT ---------------- */
  const handleOpenEdit = (item: any) => {
    setEditingItemId(item.id);
    setEditItemName(item.name);
    setEditItemOwned(item.owned_count);
    setEditItemTarget(item.target_count);
    setEditItemOpen(true);
  };

  const handleUpdateItem = async () => {
    if (!editingItemId || !editItemName.trim()) return;
    try {
      const updated = await updateLocalItem(editingItemId, editItemName, editItemOwned, editItemTarget);
      // Update local state immediately
      setEditItemOpen(false);
      setEditingItemId(null);
      setSyncedUI(false);
      await loadItems(selectedListId!);
    } catch (err) {
      console.error("Error updating item:", err);
      alert("Erro ao atualizar item.");
    }
  };

  /* ---------------- HANDLERS: DELETE ---------------- */
  const handleDeleteList = async (id: string) => {
    try {
      await markDeletedLocalList(id);
      setLists(prev => prev.filter(l => l.id !== id));
      if (selectedListId === id) {
        setSelectedListId(null);
        setItems([]);
      }
      setSyncedUI(false);
    } catch (err) {
      console.error("Error deleting list:", err);
      alert("Erro ao deletar lista.");
    }
  };

  const handleDeleteItem = async (id: string) => {
    try {
      await markDeletedLocalItem(id);
      setItems(prev => prev.filter(it => it.id !== id));
      setSyncedUI(false);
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
        await updateLocalItem(item.id, item.name, newOwnedCount, item.target_count);
        setSyncedUI(false);
        await loadItems(selectedListId!);
    } catch (err) {
        console.error("Error toggling item:", err);
        loadItems(selectedListId!); 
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
            <Button
            variant="contained"
            onClick={trySync}
            sx={{ bgcolor: onlineUI ? (syncedUI ? 'success.main' : 'warning.main') : 'error.main' }}
            >
            {onlineUI ? (syncedUI ? 'Sincronizado' : 'Não sincronizado') : 'Offline'}
            </Button>
          
          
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
                            {it.name} - {it.owned_count}/{it.target_count}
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
            fullWidth type="number" label="Quantidade Atual" 
            value={newItemOwned} onChange={(e) => setNewItemOwned(Number(e.target.value))} 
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
            fullWidth type="number" label="Quantidade Atual" 
            value={editItemOwned} onChange={(e) => setEditItemOwned(Number(e.target.value))} 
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