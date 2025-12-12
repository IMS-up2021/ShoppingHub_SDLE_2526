import { api } from "../api/client";

export const getItems = async (listId: string) => {
    const res = await api.get(`/api/lists/${listId}/items`);
    return res.data;
};

export const createItem = async (listId: string, name: string, target_count: number) => {
    const res = await api.post("/api/items", {
        list_id: listId,
        name,
        target_count
    });
    return res.data;
};

export const upsertServerItem = async (item: any) => {


    // Ensure JSONB fields are objects, not strings
    if (typeof item.owned_p === "string") {
        try { item.owned_p = JSON.parse(item.owned_p); }
        catch { item.owned_p = {}; }
    }

    if (typeof item.owned_n === "string") {
        try { item.owned_n = JSON.parse(item.owned_n); }
        catch { item.owned_n = {}; }
    }

    const res = await api.post("/api/items/upsert", item);
    return res.data;
};

export const updateItem = async (itemId: string, name: string, name_ts: string, target_count: number, target_count_ts: string, deleted: number) => {
    const res = await api.put(`/api/items/${itemId}`, {
        name,
        name_ts,
        target_count,
        target_count_ts,
        deleted
    });
    return res.data;
};

export const updateItemOwned = async (itemId: string, owned_p: Record<string, number>, owned_n: Record<string, number>) => {
    const res = await api.patch(`/api/items/${itemId}/owned`, {
        owned_p,
        owned_n
    });
    return res.data;
};

export const deleteItem = async (itemId: string) => {
    const res = await api.delete(`/api/items/${itemId}`);
    return res.data;
};
