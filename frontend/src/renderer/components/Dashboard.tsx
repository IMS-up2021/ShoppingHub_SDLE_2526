import React, { useEffect, useRef, useState } from "react";
import {
  Box, Typography, TextField, Button, Paper, List, ListItem, Divider,
  Dialog, DialogTitle, DialogContent, DialogActions, IconButton, Checkbox, Snackbar, Alert, Tabs, Tab, Menu, MenuItem
} from "@mui/material";
import SettingsIcon from "@mui/icons-material/Settings";
import DeleteIcon from "@mui/icons-material/Delete";
import EditIcon from "@mui/icons-material/Edit";
import ExitToApp from "@mui/icons-material/ExitToApp";
import ShareIcon from "@mui/icons-material/Share";
import LogoutIcon from "@mui/icons-material/Logout";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import { getLists, createList, deleteList, upsertServerList } from "../services/listsService";
import { getItems, createItem, deleteItem, updateItem, updateItemOwned, upsertServerItem } from "../services/itemsService";
import { shareList, removeListUser, getListUsers } from "../services/sharingService";
import { getLocalDb, getLocalListsTable, getLocalItemsFromList, 
  createLocalList, createLocalItem, 
  upsertLocalList, upsertLocalItem, upsertLocalListUser, 
  deleteLocalList, deleteLocalItem, 
  markDeletedLocalList, markDeletedLocalItem, 
  updateLocalItem, updateLocalList, 
  getLocalOwnedLists,
  getLocalSharedLists,
  removeLocalListUser,
  updateLocalItemOwned} from "../db/localDb";
import { getServerUserData, getLocalUserData, getServerUser } from "../services/userService";
import { getOnlineStatus, setOnlineStatus } from "../services/onlineStatus";
import { jwtDecode } from "jwt-decode";


const SYNC_INTERVAL_MS = 60000; // predefined periodic sync interval


const Dashboard: React.FC = () => {
  const [onlineUI, setOnlineUI] = useState<boolean>(getOnlineStatus());
  const [syncedUI, setSyncedUI] = useState<boolean>(true);

  const [lists, setLists] = useState<any[]>([]);
  const [ownedLists, setOwnedLists] = useState<any[]>([]);
  const [sharedLists, setSharedLists] = useState<any[]>([]);
  const [items, setItems] = useState<any[]>([]);
  const [selectedListId, setSelectedListId] = useState<string | null>(null);
  const [selectedListName, setSelectedListName] = useState<string | null>(null);

  const [user, setUser] = useState<any>(null);

  const [search, setSearch] = useState("");

  // Lists Tab State
  const [listsTab, setListsTab] = useState(0);

  // Create List State
  const [newListOpen, setNewListOpen] = useState(false);
  const [newListName, setNewListName] = useState("");

  const [sharedListOpen, setSharedListOpen] = useState(false);
  const [sharedListID, setSharedListID] = useState("");

  // Share List Dialog State
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const [shareDialogListId, setShareDialogListId] = useState<string | null>(null);
  const [sharedUsers, setSharedUsers] = useState<any[]>([]);

  // Create Item State
  const [newItemOpen, setNewItemOpen] = useState(false);
  const [newItemName, setNewItemName] = useState("");
  const [newItemOwned, setNewItemOwned] = useState(0);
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
  const [ogItemName, setOgItemName] = useState("");
  const [editItemOwned, setEditItemOwned] = useState(0);
  const [editItemP, setEditItemP] = useState("{}");
  const [editItemN, setEditItemN] = useState("{}");
  const [editItemUserP, setEditItemUserP] = useState(0);
  const [editItemUserN, setEditItemUserN] = useState(0);
  const [editItemOgOwned, setEditItemOgOwned] = useState(0);
  const [editItemTarget, setEditItemTarget] = useState(1);
  const [ogItemTarget, setOgItemTarget] = useState(1);

  const [toast, setToast] = useState<{ open: boolean; message: string; severity: "success" | "error" | "warning" | "info" }>({
    open: false,
    message: "",
    severity: "info",
  });

  const [settingsAnchorEl, setSettingsAnchorEl] = useState<null | HTMLElement>(null);
  const settingsMenuOpen = Boolean(settingsAnchorEl);

  const showToast = (message: string, severity: "success" | "error" | "warning" | "info" = "info") => {
    setToast({ open: true, message, severity });
  };

  const handleToastClose = () => {
    setToast((prev) => ({ ...prev, open: false }));
  };

  const trySync = async (notify: boolean = false) => {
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
      await syncDbs(false);
      await loadLists();

      if (selectedListId) await loadItems(selectedListId);

      if (notify) {
        showToast("Sincronizado com sucesso.", "success");
      }

    } catch (err) {
      console.error("trySync failed:", err);
      if (notify) {
        showToast("Erro ao sincronizar. Tente novamente.", "error");
      }
      setOnlineStatus(false);
      setOnlineUI(false);
    } finally {
      (trySync as any)._busy = false;
    }
  };

  const syncDbs = async (notifyError: boolean = true) => {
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
          // Handle timestamps: could be number, string number, or ISO string
          const ua = localList.updated_at ? Number(localList.updated_at) : -1;
          const ub = serverList.updated_at ? Number(serverList.updated_at) : -1;
          const isLocalNewer = ua > ub;

          // Special case: if local is newer AND marked as deleted, delete on both
          if (isLocalNewer) {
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

          // Otherwise: last-write-wins (sync newer to both)
          const newer = isLocalNewer ? localList : serverList;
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

          await upsertServerItem(localItem);
          continue;
        }


        if (!localItem && serverItem) {

          await upsertLocalItem(serverItem);
          console.log("No errors")

          continue;
        }



        if (localItem && serverItem) {
          
          // LWW for name 
          const localNameTs = localItem.name_ts ? Number(localItem.name_ts) : 0;
          const serverNameTs = serverItem.name_ts ? Number(serverItem.name_ts) : 0;

          const mergedName = localNameTs >= serverNameTs ? localItem.name : serverItem.name;
          const mergedNameTs = Math.max(localNameTs, serverNameTs);

          // LWW for target_count
          const localTargetTs = localItem.target_count_ts ? Number(localItem.target_count_ts) : 0;
          const serverTargetTs = serverItem.target_count_ts ? Number(serverItem.target_count_ts) : 0;

          const mergedTarget = localTargetTs >= serverTargetTs ? localItem.target_count : serverItem.target_count;
          const mergedTargetTs = Math.max(localTargetTs, serverTargetTs);

          // LWW for deletion
          const deteledLocal = Number(localItem.deleted || 0);
          const deteledServer = Number(serverItem.deleted || 0);

          const mergedDeleted = Math.max(deteledLocal, deteledServer);



          // Merge owned_p and owned_n by taking max per user
          const localOwnedP = typeof localItem.owned_p === "string" ? JSON.parse(localItem.owned_p) : localItem.owned_p || {};
          const serverOwnedP = typeof serverItem.owned_p === "string" ? JSON.parse(serverItem.owned_p) : serverItem.owned_p || {};


          const mergedOwnedP: Record<string, number> = { ...serverOwnedP };

          for (const [userId, count] of Object.entries(localOwnedP)) {
            if (!mergedOwnedP[userId] || count > mergedOwnedP[userId]) {
              mergedOwnedP[userId] = count;
            }

          }
          
          const localOwnedN = typeof localItem.owned_n === "string" ? JSON.parse(localItem.owned_n) : localItem.owned_n || {};
          const serverOwnedN = typeof serverItem.owned_n === "string" ? JSON.parse(serverItem.owned_n) : serverItem.owned_n || {};

          const mergedOwnedN: Record<string, number> = { ...serverOwnedN };
          for (const [userId, count] of Object.entries(localOwnedN)) {
            if (!mergedOwnedN[userId] || count > mergedOwnedN[userId]) {
              mergedOwnedN[userId] = count;
            }
          }

          const newer = {
            id: localItem.id,
            list_id: localItem.list_id,
            name: mergedName,
            name_ts: mergedNameTs,
            target_count: mergedTarget,
            target_count_ts: mergedTargetTs,
            owned_p: mergedOwnedP,
            owned_n: mergedOwnedN,
            deleted: mergedDeleted
          };



          await upsertServerItem(newer);
          await upsertLocalItem(newer);

        }
      }

      setSyncedUI(true);
      

    } catch (err) {
      console.error("Failed to retrieve user data:", err);
      if (notifyError) {
        showToast("Erro ao obter dados do utilizador.", "error");
      }
    }

  };

  /** Load Lists */
  const loadLists = async () => {
    try {
      await getLocalDb();
      const localLists = getLocalListsTable();
      const ownedLists = getLocalOwnedLists();
      const sharedLists = getLocalSharedLists();
      setLists(localLists);
      setOwnedLists(ownedLists);
      setSharedLists(sharedLists);

      if (localLists.length > 0 && !selectedListId) {
        setSelectedListId(localLists[0].id);
        setSelectedListName(localLists[0].name);
      }

      if (selectedListId && localLists.length > 0) {
        const exists = localLists.some((l) => l.id === selectedListId);
        if (!exists) {
          setSelectedListId(localLists[0].id);
          setSelectedListName(localLists[0].name);
        }
      }

    } catch (localErr) {
      console.error("Error loading lists from local DB:", localErr);
      showToast("Erro ao carregar listas locais.", "error");
    }
  
  };

  const loadItems = async (listId: string) => {
    try {
      await getLocalDb();
      const localItems = getLocalItemsFromList(listId);

      const normalized = localItems.map((it: any) => {
        // owned_p / owned_n may be stored as JSON strings in the local DB
        let owned_p: Record<string, number> = {};
        let owned_n: Record<string, number> = {};
        try {
          if (typeof it.owned_p === 'string') owned_p = JSON.parse(it.owned_p || '{}');
          else owned_p = it.owned_p || {};
        } catch (_) { owned_p = {}; }
        try {
          if (typeof it.owned_n === 'string') owned_n = JSON.parse(it.owned_n || '{}');
          else owned_n = it.owned_n || {};
        } catch (_) { owned_n = {}; }

        const total_p = Object.values(owned_p).map(v => Number(v) || 0).reduce((a, b) => a + b, 0);
        const total_n = Object.values(owned_n).map(v => Number(v) || 0).reduce((a, b) => a + b, 0);

        return {
          ...it,
          owned_p,
          owned_n,
          owned_count: total_p - total_n
        };
      });

      setItems(normalized);
    } catch (localErr) {
      console.error("Error loading items from local DB:", localErr);
      showToast("Erro ao carregar itens locais.", "error");
    }
  };

  // Initial load: run once on mount to sync and load lists
  useEffect(() => {
    (async () => {
      await loadLists();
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
    if (!newListName.trim() || !user) return;
    try {
      const newName = newListName.trim();
      const created = await createLocalList(newName);
      setNewListName("");
      setNewListOpen(false);
      await loadLists();
      setSelectedListId(created);
      setSelectedListName(newName);
      setItems([]);
      setSyncedUI(false);
      showToast("Lista criada localmente. Sincronize para enviar ao servidor.", "success");
    } catch (err) {
      console.error("Error creating list:", err);
      showToast("Erro ao criar lista.", "error");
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
      showToast("Item criado localmente. Sincronize para enviar ao servidor.", "success");
    } catch (err) {
      console.error("Error creating item:", err);
      showToast("Erro ao criar item.", "error");
    }
  };

  /* ---------------- HANDLERS: EDIT ---------------- */
  const handleOpenEdit = (item: any) => {
    let owned_p = {} as Record<string, number>;
    let owned_n = {} as Record<string, number>;
    try {
      owned_p = typeof item.owned_p === 'string' ? JSON.parse(item.owned_p || '{}') : (item.owned_p || {});
    } catch (_) { owned_p = {}; }
    try {
      owned_n = typeof item.owned_n === 'string' ? JSON.parse(item.owned_n || '{}') : (item.owned_n || {});
    } catch (_) { owned_n = {}; }

    const user_owned_p = owned_p[user.id] || 0;
    const user_owned_n = owned_n[user.id] || 0;

    const total_p = Object.values(owned_p)
      .map(Number)
      .reduce((a, b) => a + b, 0);

    const total_n = Object.values(owned_n)
      .map(Number)
      .reduce((a, b) => a + b, 0);

    const total_owned = total_p - total_n;

    setEditingItemId(item.id);
    setEditItemName(item.name);
    setOgItemName(item.name);
    setEditItemOwned(total_owned); 
    setEditItemP(owned_p);         
    setEditItemN(owned_n);
    setEditItemUserP(user_owned_p);
    setEditItemUserN(user_owned_n);
    setEditItemOgOwned(total_owned); 
    setEditItemTarget(item.target_count);
    setOgItemTarget(item.target_count);
    setEditItemOpen(true);
  };

  const handleUpdateItem = async () => {
    if (!editingItemId || !editItemName.trim()) return;

    const item = items.find(it => it.id === editingItemId);
    if (!item) return;

    const owned_p = { ...item.owned_p };
    const owned_n = { ...item.owned_n };

    const old_total = editItemOgOwned;
    const diff = editItemOwned - old_total;

    if (diff > 0) {
      owned_p[user.id] = (owned_p[user.id] || 0) + diff;
    } else if (diff < 0) {
      owned_n[user.id] = (owned_n[user.id] || 0) + -diff;
    }

    let nameTs = Date.now();

    if(editItemName === ogItemName) {
      nameTs = item.name_ts || 0;
    }

    let targetCountTs = Date.now();

    if(editItemTarget === ogItemTarget) {
      targetCountTs = item.target_count_ts || 0;
    }


    try {
      await updateLocalItem(editingItemId, editItemName, nameTs, editItemTarget, targetCountTs,owned_p, owned_n);
      setEditItemOpen(false);
      setEditingItemId(null);
      setSyncedUI(false);
      await loadItems(selectedListId!);
      showToast("Item atualizado localmente. Sincronize para enviar ao servidor.", "success");
    } catch (err) {
      console.error("Error updating item:", err);
      showToast("Erro ao atualizar item.", "error");
    }
  };

  /* ---------------- HANDLERS: DELETE ---------------- */
  const handleDeleteList = async (id: string) => {
    try {
      await markDeletedLocalList(id);
      setLists(prev => prev.filter(l => l.id !== id));
      await loadLists();
      if (selectedListId === id) {
        setSelectedListId(null);
        setSelectedListName(null);
        setItems([]);
      }
      setSyncedUI(false);
      showToast("Lista marcada para remoção. Sincronize para aplicar no servidor.", "success");
    } catch (err) {
      console.error("Error deleting list:", err);
      showToast("Erro ao deletar lista.", "error");
    }
  };

  const handleDeleteItem = async (id: string) => {
    try {
      await markDeletedLocalItem(id);
      setItems(prev => prev.filter(it => it.id !== id));
      setSyncedUI(false);
      showToast("Item marcado para remoção. Sincronize para aplicar no servidor.", "success");
    } catch (err) {
      console.error("Error deleting item:", err);
      showToast("Erro ao deletar item.", "error");
    }
  };

  /* ---------------- HANDLERS: TOGGLE ACQUIRED ---------------- */
  const handleToggleItem = async (item: any) => {

    const owned_p = { ...item.owned_p };
    const owned_n = { ...item.owned_n };
    const userID = user.id;

    const sumValues = (obj: Record<string, number>) =>
      Object.values(obj).reduce((acc, val) => acc + val, 0);

    const total_owned = sumValues(owned_p) - sumValues(owned_n);
    const isAcquired = total_owned >= item.target_count;
    let decrease = 0;
    let increase = 0;

    if(isAcquired) decrease = total_owned;
    else {
      increase = item.target_count - total_owned;
    }

    const newOwnedP: Record<string, number> = { ...owned_p };
    const newOwnedN: Record<string, number> = { ...owned_n };

    newOwnedP[userID] = (newOwnedP[userID] || 0) + increase;
    newOwnedN[userID] = (newOwnedN[userID] || 0) + decrease;



    try {
      await updateLocalItemOwned(item.id,newOwnedP, newOwnedN);
      setSyncedUI(false);
      await loadItems(selectedListId!);
    } catch (err) {
      console.error("Error toggling item:", err);
      showToast("Erro ao atualizar estado do item.", "error");
      loadItems(selectedListId!); 
    }
  };

  /* ---------------- HANDLERS: SHARED LIST ---------------- */
  const handleJoinSharedList = async () => {
    if (!sharedListID.trim()) return;
    const isOnline = getOnlineStatus();

    if(!isOnline ) {
      showToast("Você precisa estar online para juntar a uma lista compartilhada.", "warning");
      return;
    }

    try {
      const response = await shareList(sharedListID);

      // Check if the response contains an error (server returned 400/404)
      if (response.error) {
        showToast(response.error, "error");
        return;
      }

      // Success - show message and update local state
      showToast(response.message || "Juntou-se à lista com sucesso!", "success");
      
      const userId = localStorage.getItem('user_id');
      if (userId) {
        await upsertLocalListUser({ list_id: sharedListID, user_id: userId });
      }
      
      setSharedListID("");
      setSharedListOpen(false);
      await syncDbs(); // Sync to get the full list data from server
      await loadLists();
    } catch (err: any) {
      console.error("Error joining shared list:", err);
      // If it's a network error or 5xx, go offline and close dialog
      if (!err.response || err.response.status >= 500) {
        setOnlineStatus(false);
        setOnlineUI(false);
        setSharedListOpen(false);
        showToast("Desconectado. Menu fechado.", "warning");
      } else {
        const errorMsg = err.response?.data?.error || err.message || "Erro ao juntar à lista compartilhada.";
        showToast(errorMsg, "error");
      }
    }
  };

  const handleLeaveList = async (listId: string) => {
    if (!getOnlineStatus()) {
      showToast("Você precisa estar online para sair de uma lista compartilhada.", "warning");
      return;
    }
    try {
      // We remove the user from the both local and server list_users table, we then delete the list locally
      const userId = localStorage.getItem('user_id');
      if (userId) {
        await removeListUser(listId, userId); // Delete from server first so if it fails we don't lose local data
        await removeLocalListUser(listId, userId);
      } else {
        showToast("Erro ao sair da lista compartilhada: ID do usuário não encontrado.", "error");
        return;
      }
      await deleteLocalList(listId);
      setSharedLists(prev => prev.filter(l => l.id !== listId));
      if (selectedListId === listId) {
        setSelectedListId(null);
        setSelectedListName(null);
        setItems([]);
      }
      showToast("Saiu da lista compartilhada.", "success");

    } catch (err) {
      console.error("Error leaving shared list:", err);
      showToast("Erro ao sair da lista compartilhada.", "error");
    }
  };

  const handleOpenShareDialog = async (listId: string) => {
    if (!getOnlineStatus()) {
      showToast("Você precisa estar online para gerir partilhas.", "warning");
      return;
    }
    setShareDialogListId(listId);
    setShareDialogOpen(true);
    try {
      const users = await getListUsers(listId);
      setSharedUsers(users);
    } catch (err: any) {
      console.error("Error loading list users:", err);
      // If it's a network error or 5xx, go offline and close dialog
      if (!err.response || err.response.status >= 500) {
        setOnlineStatus(false);
        setOnlineUI(false);
        setShareDialogOpen(false);
        showToast("Desconectado. Menu fechado.", "warning");
      } else {
        showToast("Erro ao carregar utilizadores da lista.", "error");
      }
    }
  };

  const handleRemoveShareUser = async (listId: string, userId: string) => {
    if (!getOnlineStatus()) {
      showToast("Você precisa estar online para remover utilizadores.", "warning");
      return;
    }
    try {
      await removeListUser(listId, userId);
      setSharedUsers(prev => prev.filter(u => u.id !== userId));
      showToast("Utilizador removido da lista.", "success");
    } catch (err: any) {
      console.error("Error removing user:", err);
      // If it's a network error or 5xx, go offline and close dialog
      if (!err.response || err.response.status >= 500) {
        setOnlineStatus(false);
        setOnlineUI(false);
        setShareDialogOpen(false);
        showToast("Desconectado. Menu fechado.", "warning");
      } else {
        showToast("Erro ao remover utilizador.", "error");
      }
    }
  };

  const handleCopyShareLink = (listId: string) => {
    const shareLink = `${listId}`;
    navigator.clipboard.writeText(shareLink);
    showToast("Link copiado para a área de transferência!", "success");
  };

  const handleSettingsClick = (event: React.MouseEvent<HTMLElement>) => {
    setSettingsAnchorEl(event.currentTarget);
  };

  const handleSettingsClose = () => {
    setSettingsAnchorEl(null);
  };

  const handleLogout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user_id');
    window.location.href = '/';
  };
  
  /* ---------------- FILTER ---------------- */
  const filteredLists = lists.filter(l => l.name.toLowerCase().includes(search));
  const filteredOwnedLists = ownedLists.filter(l => l.name.toLowerCase().includes(search));
  const filteredSharedLists = sharedLists.filter(l => l.name.toLowerCase().includes(search));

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
            onClick={() => trySync(true)}
            sx={{ 
              bgcolor: onlineUI ? (syncedUI ? 'success.main' : 'warning.main') : 'error.main',
              outline: 'none',
              boxShadow: 'none',
              '&:hover': {
                bgcolor: onlineUI ? (syncedUI ? 'success.main' : 'warning.main') : 'error.main'
              },
              '&:focus': {
                bgcolor: onlineUI ? (syncedUI ? 'success.main' : 'warning.main') : 'error.main',
                outline: 'none',
                boxShadow: 'none'
              },
              '&:active': {
                bgcolor: onlineUI ? (syncedUI ? 'success.main' : 'warning.main') : 'error.main'
              }
            }}
            >
            {onlineUI ? (syncedUI ? 'Sincronizado' : 'Não sincronizado') : 'Offline'}
            </Button>
          
          
          <IconButton
            onClick={handleSettingsClick}
            sx={{ color: 'success.main', outline: 'none', boxShadow: 'none', '&:focus': { outline: 'none', boxShadow: 'none' } }}
          >
            <SettingsIcon />
          </IconButton>
          <Menu
            anchorEl={settingsAnchorEl}
            open={settingsMenuOpen}
            onClose={handleSettingsClose}
            anchorOrigin={{
              vertical: 'bottom',
              horizontal: 'right',
            }}
            transformOrigin={{
              vertical: 'top',
              horizontal: 'right',
            }}
          >
            <MenuItem disabled sx={{ opacity: 1, '&.Mui-disabled': { opacity: 1 } }}>
              <Box>
                <Typography variant="body2" fontWeight="bold">{localStorage.getItem('username') || 'Utilizador'}</Typography>
                <Typography variant="caption" color="text.secondary">{localStorage.getItem('email') || ''}</Typography>
              </Box>
            </MenuItem>
            <Divider />
            <MenuItem onClick={handleLogout} sx={{ outline: 'none', boxShadow: 'none', '&:focus': { outline: 'none', boxShadow: 'none' } }}>
              <LogoutIcon fontSize="small" sx={{ mr: 1 }} />
              Terminar sessão
            </MenuItem>
          </Menu>
        </Box>
      </Box>

      {/* MAIN CONTENT */}
      <Box display="flex" gap={2} p={2} flex={1}>

        {/* --- LISTS PANEL WITH TABS --- */}
        <Paper sx={{ flex: 1, p: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <Tabs 
            value={listsTab} 
            onChange={(e, newValue) => setListsTab(newValue)} 
            sx={{ 
              borderBottom: 'none',
              '& .MuiTab-root': { 
                flex: 1,
                backgroundColor: '#f5f5f5',
                // Ensure selected tab stays white even on hover/focus
                '&.Mui-selected': {
                  backgroundColor: 'white',
                  borderBottom: '2px solid white',
                  // Increase specificity for hover/focus on selected
                  '&:hover, &:focus': {
                    backgroundColor: 'white',
                  },
                },
                '&:hover': {
                  backgroundColor: '#f5f5f5',
                },
                '&:focus': {
                  backgroundColor: '#f5f5f5',
                  outline: 'none',
                },
              },
              '& .MuiTabs-root': {
                borderRadius: '4px 4px 0 0'
              }
            }}
          >
            <Tab label="Minhas listas" />
            <Tab label="Listas compartilhadas" />
          </Tabs>

          <Box sx={{ p: 2, flex: 1, overflowY: 'auto' }}>
            {/* Tab 0: Owned Lists */}
            {listsTab === 0 && (
              <>
                {filteredOwnedLists.length === 0 ? (
                  <Typography sx={{ color: 'grey.500', textAlign: 'center', py: 4 }}>
                    Nenhuma lista criada ainda.
                  </Typography>
                ) : (
                  <List>
                    {filteredOwnedLists.map(l => (
                      <ListItem key={l.id} disablePadding sx={{ mb: 1 }}>
                        <Paper
                          onClick={() => {setSelectedListId(l.id); setSelectedListName(l.name);}}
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
                          <Box display="flex" gap={0.5}>
                            <IconButton
                              onClick={(e) => { 
                                e.stopPropagation(); 
                                if (!onlineUI) {
                                  showToast("Você precisa estar online para gerir partilhas.", "warning");
                                } else {
                                  handleOpenShareDialog(l.id); 
                                }
                              }}
                              size="small"
                              sx={{ 
                                color: 'grey.500',
                                outline: 'none',
                                boxShadow: 'none',
                                '&:hover': { color: 'primary.main' },
                                '&:focus': { outline: 'none', boxShadow: 'none' }
                              }}
                            >
                              <ShareIcon fontSize="small" />
                            </IconButton>
                            <IconButton
                              onClick={(e) => { 
                                e.stopPropagation(); 
                                handleDeleteList(l.id); 
                              }}
                              size="small"
                              sx={{ color: 'grey.500', outline: 'none', boxShadow: 'none', '&:hover': { color: 'red' }, '&:focus': { outline: 'none', boxShadow: 'none' } }}
                            >
                              <DeleteIcon fontSize="small" />
                            </IconButton>
                          </Box>
                        </Paper>
                      </ListItem>
                    ))}
                  </List>
                )}
                <Divider sx={{ my: 2 }} />
                <Button fullWidth variant="contained" sx={{ 
                  bgcolor: "success.main",
                  outline: 'none',
                  boxShadow: 'none',
                  '&:hover': { bgcolor: "success.main" },
                  '&:focus': { bgcolor: "success.main", outline: 'none', boxShadow: 'none' },
                  '&:active': { bgcolor: "success.main" }
                }} onClick={() => setNewListOpen(true)}>
                  + Nova lista
                </Button>
              </>
            )}

            {/* Tab 1: Shared Lists */}
            {listsTab === 1 && (
              <>
                {filteredSharedLists.length === 0 ? (
                  <Typography sx={{ color: 'grey.500', textAlign: 'center', py: 4 }}>
                    Nenhuma lista compartilhada ainda.
                  </Typography>
                ) : (
                  <List>
                    {filteredSharedLists.map(l => (
                      <ListItem key={l.id} disablePadding sx={{ mb: 1 }}>
                        <Paper
                          onClick={() => {setSelectedListId(l.id); setSelectedListName(l.name);}}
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
                              if (!onlineUI) {
                                showToast("Você precisa estar online para sair de uma lista compartilhada.", "warning");
                              } else {
                                handleLeaveList(l.id); 
                              }
                            }}
                            size="small"
                            sx={{ color: 'grey.500', outline: 'none', boxShadow: 'none', '&:hover': { color: 'red' }, '&:focus': { outline: 'none', boxShadow: 'none' } }}
                          >
                            <ExitToApp fontSize="small" />
                          </IconButton>
                        </Paper>
                      </ListItem>
                    ))}
                  </List>
                )}
                <Divider sx={{ my: 2 }} />
                <Button fullWidth variant="contained" sx={{ 
                  bgcolor: "success.main",
                  outline: 'none',
                  boxShadow: 'none',
                  '&:hover': { bgcolor: "success.main" },
                  '&:focus': { bgcolor: "success.main", outline: 'none', boxShadow: 'none' },
                  '&:active': { bgcolor: "success.main" }
                }} onClick={() => {
                  if (!onlineUI) {
                    showToast("Você precisa estar online para juntar a uma lista compartilhada.", "warning");
                  } else {
                    setSharedListOpen(true);
                  }
                }}>
                  + Juntar a lista compartilhada
                </Button>
              </>
            )}
          </Box>
        </Paper>

        {/* --- ITEMS PANEL --- */}
        <Paper sx={{ flex: 2, p: 2 }}>
          {selectedListId ? (
            <>
              <Typography variant="h6" mb={2}>Itens da lista {selectedListName}</Typography>
              <List>
                {filteredItems.map(it => {
                  const owned_p = it.owned_p || {};
                  const owned_n = it.owned_n || {};
                  const total_p = Object.values(owned_p)
                    .map(Number)
                    .reduce((a, b) => a + b, 0);

                  const total_n = Object.values(owned_n)
                    .map(Number)
                    .reduce((a, b) => a + b, 0);
                  const total_owned = total_p - total_n;
                  const isAcquired = total_owned >= it.target_count;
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
                            {it.name} - {total_owned}/{it.target_count}
                          </Typography>
                        </Box>
                        
                        <Box>
                           <IconButton 
                             onClick={() => handleOpenEdit(it)} 
                             sx={{ color: 'grey.500', outline: 'none', boxShadow: 'none', '&:hover': { color: 'primary.main' }, '&:focus': { outline: 'none', boxShadow: 'none' } }}
                           >
                             <EditIcon />
                           </IconButton>

                          <IconButton 
                            onClick={() => handleDeleteItem(it.id)} 
                            sx={{ color: 'grey.500', outline: 'none', boxShadow: 'none', '&:hover': { color: 'red' }, '&:focus': { outline: 'none', boxShadow: 'none' } }}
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
              <Button fullWidth variant="contained" sx={{ 
                bgcolor: "success.main",
                outline: 'none',
                boxShadow: 'none',
                '&:hover': { bgcolor: "success.main" },
                '&:focus': { bgcolor: "success.main", outline: 'none', boxShadow: 'none' },
                '&:active': { bgcolor: "success.main" }
              }} onClick={() => setNewItemOpen(true)}>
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
          <Button onClick={() => setNewListOpen(false)} sx={{ outline: 'none', boxShadow: 'none', '&:focus': { outline: 'none', boxShadow: 'none' } }}>Cancelar</Button>
          <Button variant="contained" onClick={handleCreateList} sx={{ outline: 'none', boxShadow: 'none', '&:focus': { outline: 'none', boxShadow: 'none' } }}>Criar</Button>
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
          <Button onClick={() => setNewItemOpen(false)} sx={{ outline: 'none', boxShadow: 'none', '&:focus': { outline: 'none', boxShadow: 'none' } }}>Cancelar</Button>
          <Button variant="contained" onClick={handleCreateItem} sx={{ outline: 'none', boxShadow: 'none', '&:focus': { outline: 'none', boxShadow: 'none' } }}>Adicionar</Button>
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
          <Button onClick={() => setEditItemOpen(false)} sx={{ outline: 'none', boxShadow: 'none', '&:focus': { outline: 'none', boxShadow: 'none' } }}>Cancelar</Button>
          <Button variant="contained" onClick={handleUpdateItem} sx={{ outline: 'none', boxShadow: 'none', '&:focus': { outline: 'none', boxShadow: 'none' } }}>Salvar</Button>
        </DialogActions>
      </Dialog>

      {/* 4. Join Shared List */}
      <Dialog open={sharedListOpen} onClose={() => setSharedListOpen(false)}>
        <DialogTitle>Juntar à lista compartilhada</DialogTitle>
        <DialogContent>
          <TextField 
            autoFocus margin="dense" fullWidth label="ID da lista compartilhada" 
            value={sharedListID} onChange={(e) => setSharedListID(e.target.value)} 
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setSharedListOpen(false)} sx={{ outline: 'none', boxShadow: 'none', '&:focus': { outline: 'none', boxShadow: 'none' } }}>Cancelar</Button>
          <Button variant="contained" onClick={handleJoinSharedList} sx={{ outline: 'none', boxShadow: 'none', '&:focus': { outline: 'none', boxShadow: 'none' } }}>Juntar</Button>
        </DialogActions>
      </Dialog>

      {/* 5. Share List (view users and copy link) */}
      <Dialog open={shareDialogOpen} onClose={() => setShareDialogOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Partilhar lista</DialogTitle>
        <DialogContent>
          <Typography variant="subtitle2" sx={{ mt: 2, mb: 1 }}>Utilizadores com acesso:</Typography>
          {sharedUsers.length === 0 ? (
            <Typography variant="body2" color="text.secondary">Nenhum utilizador tem acesso a esta lista.</Typography>
          ) : (
            <List sx={{ border: '1px solid #e0e0e0', borderRadius: 1, mb: 2 }}>
              {sharedUsers.map((user) => (
                <ListItem key={user.id} sx={{ py: 1, px: 2, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Typography variant="body2">{user.username}</Typography>
                  <IconButton
                    size="small"
                    onClick={() => handleRemoveShareUser(shareDialogListId!, user.id)}
                    sx={{ color: 'grey.500', outline: 'none', boxShadow: 'none', '&:hover': { color: 'red' }, '&:focus': { outline: 'none', boxShadow: 'none' } }}
                  >
                    <DeleteIcon fontSize="small" />
                  </IconButton>
                </ListItem>
              ))}
            </List>
          )}
          
          <Typography variant="subtitle2" sx={{ mt: 2, mb: 1 }}>Link para partilhar:</Typography>
          <Box display="flex" gap={1} sx={{ bgcolor: '#f5f5f5', p: 1.5, borderRadius: 1 }}>
            <TextField
              size="small"
              fullWidth
              value={`${shareDialogListId}`}
              InputProps={{ readOnly: true }}
              variant="outlined"
            />
            <IconButton
              onClick={() => handleCopyShareLink(shareDialogListId!)}
              sx={{ color: 'primary.main', outline: 'none', boxShadow: 'none', '&:focus': { outline: 'none', boxShadow: 'none' } }}
            >
              <ContentCopyIcon />
            </IconButton>
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setShareDialogOpen(false)} sx={{ outline: 'none', boxShadow: 'none', '&:focus': { outline: 'none', boxShadow: 'none' } }}>Fechar</Button>
        </DialogActions>
      </Dialog>

        <Snackbar
          open={toast.open}
          autoHideDuration={4000}
          onClose={handleToastClose}
          anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        >
          <Alert onClose={handleToastClose} severity={toast.severity} sx={{ width: "100%" }}>
            {toast.message}
          </Alert>
        </Snackbar>
    </Box>
  );
};

export default Dashboard;