import { api } from "../api/client";

export const getLists = async (ownerId: string) => {
    const res = await api.get(`/api/lists?owner_id=${ownerId}`);
    return res.data;
};

export const getSharedLists = async () => {
    const res = await api.get("/api/lists/shared");
    return res.data;
};

export const upsertServerList = async (list: {
    id: string;
    name: string;
    owner_id?: string;
    updated_at?: string;
}) => {
    const res = await api.post("/api/lists/upsert", list);
    return res.data;
};

export const createList = async (name: string, ownerId: string) => {
    const res = await api.post("/api/lists", { name, owner_id: ownerId });
    return res.data;
};

export const deleteList = async (listId: string) => {
    const res = await api.delete(`/api/lists/${listId}`);
    return res.data;
};