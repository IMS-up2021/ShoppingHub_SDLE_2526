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

export const upsertServerItem = async (item: {
    id: string;
    list_id: string;
    name: string;
    target_count?: number;
    owned_count?: number;
    updated_at?: string;
}) => {
    const res = await api.post("/api/items/upsert", item);
    return res.data;
};

export const updateItem = async (itemId: string, name: string, owned_count: number, target_count: number) => {
    const res = await api.put(`/api/items/${itemId}`, {
        name,
        owned_count,
        target_count
    });
    return res.data;
};

export const updateItemOwned = async (itemId: string, owned_count: number) => {
    const res = await api.patch(`/api/items/${itemId}/owned`, {
        owned_count
    });
    return res.data;
};

export const deleteItem = async (itemId: string) => {
    const res = await api.delete(`/api/items/${itemId}`);
    return res.data;
};
