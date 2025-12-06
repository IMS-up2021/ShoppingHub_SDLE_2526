import { api } from "../api/client";

export const getItems = async (listId: string) => {
    const res = await api.get(`/api/lists/${listId}/items`);
    return res.data;
};

export const createItem = async (
    listId: string,
    name: string,
    target_count: number
) => {
    const res = await api.post("/api/items", {
        list_id: listId,
        name,
        target_count
    });
    return res.data;
};

export const updateOwned = async (itemId: string, owned_count: number) => {
    const res = await api.post(`/api/items/${itemId}/update_owned`, {
        owned_count
    });
    return res.data;
};
