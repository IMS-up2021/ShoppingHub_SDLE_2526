import React, { useEffect, useRef, useState } from "react";
import {
  Box, Typography, TextField, Button, Paper, List, ListItem, Divider,
  Dialog, DialogTitle, DialogContent, DialogActions
} from "@mui/material";
import SettingsIcon from "@mui/icons-material/Settings";
import { getLists, createList, upsertServerList } from "../services/listsService";
import { getItems, createItem, upsertServerItem } from "../services/itemsService";
import { getLocalDb, getLocalListsTable, getLocalItemsFromList, createLocalList, createLocalItem, upsertLocalItem, upsertLocalList, upsertLocalListUser } from "../db/localDb";
import { getServerUserData, getLocalUserData, getServerUser } from "../services/userService";
import { getOnlineStatus, setOnlineStatus } from "../services/onlineStatus";

const SYNC_INTERVAL_MS = 60000; // predefined periodic sync interval


const Dashboard: React.FC = () => {
  const [onlineUI, setOnlineUI] = useState<boolean>(getOnlineStatus());
  const [syncedUI, setSyncedUI] = useState<boolean>(true);

  const [lists, setLists] = useState<any[]>([]);
  const [items, setItems] = useState<any[]>([]);
  const [selectedListId, setSelectedListId] = useState<string | null>(null);

  // SEARCH
  const [search, setSearch] = useState("");

  // Dialogs
  const [newListOpen, setNewListOpen] = useState(false);
  const [newListName, setNewListName] = useState("");

  const [newItemOpen, setNewItemOpen] = useState(false);
  const [newItemName, setNewItemName] = useState("");
  const [newItemTarget, setNewItemTarget] = useState(1);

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

        let serverData = null;
        const isOnline = getOnlineStatus();

        if(isOnline) {
          serverData = await getServerUserData();
        }
        
        let localData = await getLocalUserData();

        // Merge by id using updated_at (last-write-wins)
        const mergeById = <T extends { id: string; updated_at?: string }>(a: T[], b: T[]) => {
          const map = new Map<string, T>();
          for (const x of a) map.set(x.id, x);
          for (const y of b) {
            const existing = map.get(y.id);
            if (!existing) { map.set(y.id, y); continue; }
            const ua = existing.updated_at ? Date.parse(existing.updated_at) : -1;
            const ub = y.updated_at ? Date.parse(y.updated_at) : -1;
            map.set(y.id, (ub >= ua) ? y : existing);
          }
          return Array.from(map.values());
        };

        if(isOnline) {
          const mergedLists = mergeById(localData.allLists, serverData.allLists);
          const mergedItems = mergeById(localData.allItems, serverData.allItems);

          // Apply merged result to both stores
          await getLocalDb();
          for (const list of mergedLists) {
            await upsertLocalList(list);
            await upsertServerList(list);
          }
          // Ensure local list_users has memberships for shared lists from server
          for (const shared of serverData.sharedLists) {
            await upsertLocalListUser({ list_id: shared.id, user_id: serverData.userId });
          }
          for (const item of mergedItems) {
            await upsertLocalItem(item);
            await upsertServerItem(item);
          }

          setSyncedUI(true);
        }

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
    } catch (localErr) {
      console.error("Error loading lists from local DB:", localErr);
    }
  
  };

  /** Load Items */
  const loadItems = async (listId: string) => {
    try {
      await getLocalDb();
      const localItems = getLocalItemsFromList(listId);
      setItems(localItems);
    } catch (localErr) {
      console.error("Error loading items from local DB:", localErr);
    }
  };

  // Runs once on mount; guard against React StrictMode double-invocation
  const loggedOnceRef = useRef(false);
  useEffect(() => {
    if (loggedOnceRef.current) return;
    loggedOnceRef.current = true;
    syncDbs();
  }, []);

  // Periodic sync when online only
  useEffect(() => {
    const id = setInterval(() => {
      if (!getOnlineStatus()) return;
      void trySync();
    }, SYNC_INTERVAL_MS);
    return () => clearInterval(id);
  }, []);


  
  useEffect(() => { loadLists(); }, []);
  useEffect(() => { if (selectedListId) loadItems(selectedListId); }, [selectedListId]);
  /** Create List */
  const handleCreateList = async () => {
    if (!newListName.trim()) return;

    await createLocalList(newListName);
    setNewListName("");
    setNewListOpen(false);
    await loadLists();
    setSyncedUI(false);
  };

  /** Create Item */
  const handleCreateItem = async () => {
    if (!newItemName.trim() || !selectedListId) return;

    await createLocalItem(selectedListId, newItemName, newItemTarget);
    setNewItemName("");
    setNewItemTarget(1);
    setNewItemOpen(false);
    await loadItems(selectedListId);
    setSyncedUI(false);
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

      {/* ---------------------------------- */}
      {/*  NEW LIST DIALOG */}
      {/* ---------------------------------- */}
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

      {/* ---------------------------------- */}
      {/*  NEW ITEM DIALOG */}
      {/* ---------------------------------- */}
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
